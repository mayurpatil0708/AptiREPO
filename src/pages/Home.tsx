import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight,
  Award,
  BarChart3,
  Check,
  Clock,
  Flame,
  Play,
  RotateCcw,
} from 'lucide-react'
import type { Mode, Snapshot } from '../domain/models.ts'
import { db } from '../store/db.ts'
import { DEFAULT_SETTINGS } from '../store/preferences.ts'
import { DEFAULT_PROFILE } from '../store/profile.ts'
import { createSession, describeStorageError, getOpenSession, submitSession } from '../store/repository.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import { useWriter } from '../hooks/useWriter.ts'
import { computeAllTimeProgress, computeDailyActivity } from '../features/analytics/aggregate.ts'
import { resolveDailyPlan, type ResolvedPlanTask } from '../features/dashboard/recommendations.ts'
import { evaluateAchievements } from '../features/achievements/achievements.ts'
import { HeroIllustration } from '../components/HeroIllustration.tsx'
import { OnboardingModal } from '../components/OnboardingModal.tsx'
import { Dialog } from '../components/Dialog.tsx'
import { Banner, SkeletonCard } from '../components/Status.tsx'
import { Button } from '../components/Button.tsx'
import { useToast } from '../components/Toast.tsx'
import { daysUntilLocalDate, getGreeting, localDay } from '../utils/dates.ts'
import { formatPct } from '../utils/format.ts'
import {
  buildPoolCandidates,
  orderPoolsForAllocation,
  resolvePools,
  sampleSnapshotsFromPools,
} from '../data/selection.ts'

function lastSevenDays(today: string): { day: string; shortLabel: string }[] {
  const [y, m, d] = today.split('-').map(Number)
  const out: { day: string; shortLabel: string }[] = []
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(y!, m! - 1, d! - i)
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
    out.push({ day: key, shortLabel: weekdays[dt.getDay()]! })
  }
  return out
}

function sessionRoute(id: string, mode: Mode): string {
  return mode === 'mock' || mode === 'custom' ? `/exam/${id}` : `/practice/${id}`
}

export default function Home() {
  const navigate = useNavigate()
  const { push } = useToast()
  const { manifest, loading: catLoading, stale, error, retry } = useCatalog()

  // Track active local day across visibility, focus, and exact midnight rollover
  const [activeDay, setActiveDay] = useState(() => localDay())
  const [nowTick, setNowTick] = useState(() => Date.now())

  // Omit defaults so undefined reliably signals IndexedDB loading (prevents first-visit flash)
  const attempts = useLiveQuery(() => db.attempts.toArray(), [])
  const sessions = useLiveQuery(() => db.sessions.toArray(), [])
  const notes = useLiveQuery(() => db.notes.toArray(), [])
  const queue = useLiveQuery(() => db.queue.toArray(), [])
  const settingsRow = useLiveQuery(async () => (await db.settings.get('settings')) ?? null, [])
  const profileRow = useLiveQuery(async () => (await db.profile.get('profile')) ?? null, [])
  const storedPlanRow = useLiveQuery(async () => (await db.dailyPlans.get(activeDay)) ?? null, [activeDay])
  const openSession = useLiveQuery(async () => {
    const c = await db.meta.get('control')
    if (!c || !('openId' in c) || !c.openId) return null
    const s = await db.sessions.get(c.openId)
    return s && s.status !== 'submitted' ? s : null
  }, [])

  // Exact midnight / next-dueAt boundary timer (zero 30s polling!)
  useEffect(() => {
    const syncClock = () => {
      const nextDay = localDay()
      setActiveDay(prev => (prev === nextDay ? prev : nextDay))
      setNowTick(Date.now())
    }
    const now = Date.now()
    const d = new Date(now)
    const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 1).getTime()
    const nextDue = (queue ?? [])
      .map(q => q.dueAt)
      .filter(t => t > now)
      .sort((a, b) => a - b)[0]
    const wakeAt = nextDue ? Math.min(nextDue + 250, nextMidnight) : nextMidnight
    const delay = Math.max(500, Math.min(wakeAt - now, 2_147_483_000))
    const timer = window.setTimeout(syncClock, delay)

    const onVis = () => {
      if (!document.hidden) syncClock()
    }
    window.addEventListener('focus', syncClock)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', syncClock)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [queue, nowTick])

  const localLoaded =
    attempts !== undefined &&
    sessions !== undefined &&
    notes !== undefined &&
    queue !== undefined &&
    settingsRow !== undefined &&
    profileRow !== undefined &&
    openSession !== undefined &&
    storedPlanRow !== undefined

  const settings = settingsRow ?? DEFAULT_SETTINGS
  const profile = profileRow ?? DEFAULT_PROFILE

  const [onboardingOpen, setOnboardingOpen] = useState(false)
  const [roadmapOpen, setRoadmapOpen] = useState(false)
  const [timeMinutes, setTimeMinutes] = useState<5 | 10 | 15 | 30>(10)
  const [timeCountOverride, setTimeCountOverride] = useState<number | null>(null)
  const [timeCountDraft, setTimeCountDraft] = useState<string | null>(null)
  const [busyTask, setBusyTask] = useState<string | null>(null)
  const [conflictSession, setConflictSession] = useState<{ id: string; mode: Mode } | null>(null)
  const busyRef = useRef(false)
  const expiredHandledRef = useRef<string | null>(null)
  const lastPersistedSigRef = useRef<string>('')

  const closeOnboarding = useCallback(() => setOnboardingOpen(false), [])
  const closeRoadmap = useCallback(() => setRoadmapOpen(false), [])
  const closeConflict = useCallback(() => setConflictSession(null), [])

  // Only attempt auto-submit if this tab holds the writer lease for the expired session
  const expiredOpenId =
    openSession && openSession.deadlineAt !== null && nowTick >= openSession.deadlineAt
      ? openSession.id
      : undefined
  const hasExpiredLease = useWriter(expiredOpenId, Boolean(expiredOpenId))

  useEffect(() => {
    if (!expiredOpenId || !openSession || !hasExpiredLease) return
    if (expiredHandledRef.current === openSession.id) return
    expiredHandledRef.current = openSession.id
    submitSession(openSession.id, 'timeout')
      .then(() => {
        push({
          tone: 'info',
          title: 'Your timed test ended',
          description: `${openSession.label} was submitted automatically.`,
        })
        navigate(`/results/${openSession.id}`)
      })
      .catch(err => {
        expiredHandledRef.current = null
        push({
          tone: 'danger',
          title: 'Could not auto-submit expired test',
          description: describeStorageError(err),
        })
      })
  }, [expiredOpenId, openSession, hasExpiredLease, navigate, push])

  const progress = useMemo(
    () => (manifest && attempts ? computeAllTimeProgress(attempts, manifest) : null),
    [manifest, attempts],
  )
  const daily = useMemo(() => computeDailyActivity(attempts ?? []), [attempts])

  const todayStats = useMemo(() => {
    const list = attempts ?? []
    const gradedToday = list.filter(a => a.day === activeDay && a.correct !== null)
    const uniqueIds = new Set(gradedToday.map(a => a.ref.id))
    const rightCount = gradedToday.filter(a => a.correct).length
    return {
      uniqueToday: uniqueIds.size,
      accuracy: gradedToday.length > 0 ? Math.round((100 * rightCount) / gradedToday.length) : null,
    }
  }, [attempts, activeDay])

  const recentSessionSummary = useMemo(() => {
    const submitted = (sessions ?? [])
      .filter(s => s.status === 'submitted' && s.submittedAt !== null)
      .sort((a, b) => (b.submittedAt ?? 0) - (a.submittedAt ?? 0))[0]
    if (!submitted) return null
    const sa = (attempts ?? []).filter(a => a.sessionId === submitted.id && a.correct !== null)
    const right = sa.filter(a => a.correct).length
    return {
      id: submitted.id,
      label: submitted.label,
      accText: formatPct(right, sa.length),
      right,
      answered: sa.length,
    }
  }, [sessions, attempts])

  const planResult = useMemo(() => {
    if (!manifest || !attempts || !queue) return null
    return resolveDailyPlan({
      manifest,
      attempts,
      queue,
      profile,
      dailyGoal: settings.dailyGoal,
      existingPlan: storedPlanRow ?? null,
    })
  }, [manifest, attempts, queue, profile, settings.dailyGoal, storedPlanRow])

  // Persist frozen daily plan slots cleanly without write loops
  useEffect(() => {
    if (!planResult || !localLoaded) return
    const sig = JSON.stringify({
      day: planResult.storedPlan.day,
      catalogVersion: planResult.storedPlan.catalogVersion,
      goalAtFreeze: planResult.storedPlan.goalAtFreeze,
      slots: planResult.storedPlan.slots,
    })
    if (sig === lastPersistedSigRef.current) return
    const existingSig = storedPlanRow
      ? JSON.stringify({
          day: storedPlanRow.day,
          catalogVersion: storedPlanRow.catalogVersion,
          goalAtFreeze: storedPlanRow.goalAtFreeze,
          slots: storedPlanRow.slots,
        })
      : ''
    if (sig === existingSig) {
      lastPersistedSigRef.current = sig
      return
    }
    lastPersistedSigRef.current = sig
    db.dailyPlans.put(planResult.storedPlan).catch(() => {})
  }, [planResult, localLoaded, storedPlanRow])

  const achievements = useMemo(
    () => evaluateAchievements(manifest, sessions ?? [], attempts ?? [], notes ?? []),
    [manifest, sessions, attempts, notes],
  )
  const unlockedCount = achievements.filter(a => a.unlocked).length

  const weekBars = useMemo(() => {
    const days = lastSevenDays(activeDay)
    return days.map(d => ({ ...d, count: daily.countsByDay.get(d.day) ?? 0 }))
  }, [activeDay, daily.countsByDay])
  const weeklySolved = useMemo(() => weekBars.reduce((s, d) => s + d.count, 0), [weekBars])
  const maxWeekBar = Math.max(1, settings.dailyGoal, ...weekBars.map(d => d.count))

  const daysToExam = profile.examDate ? daysUntilLocalDate(profile.examDate) : null
  const totalDistinct = progress?.totalDistinct ?? 0

  // Historical solving pace for Smart Practice by Available Time
  const paceEstimate = useMemo(() => {
    const graded = (attempts ?? []).filter(a => a.correct !== null && a.activeMs > 0)
    if (graded.length >= 5) {
      const avgSec = Math.max(20, Math.min(240, Math.round(graded.reduce((s, a) => s + a.activeMs, 0) / graded.length / 1000)))
      return { secPerQ: avgSec, source: 'based on your history' as const }
    }
    return { secPerQ: 60, source: 'default estimate' as const }
  }, [attempts])
  const suggestedTimeCount = Math.max(2, Math.min(40, Math.round((timeMinutes * 60) / paceEstimate.secPerQ)))
  const effectiveTimeCount = timeCountOverride ?? suggestedTimeCount
  const displayedTimeDraft = timeCountDraft ?? String(effectiveTimeCount)

  const commitTimeCountDraft = () => {
    if (timeCountDraft === null) return
    const parsed = Math.floor(Number(timeCountDraft.trim()))
    if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 40) {
      setTimeCountOverride(parsed)
    }
    setTimeCountDraft(null)
  }

  // Deterministic roadmap data when examDate is set
  const roadmap = useMemo(() => {
    if (!manifest || !progress || daysToExam === null || daysToExam < 0) return null
    const startedTopics = manifest.topics.filter(t => {
      const tp = progress.byTopic.get(t.key)
      return tp && tp.byDifficulty.easy.n + tp.byDifficulty.medium.n + tp.byDifficulty.hard.n > 0
    }).length
    const remainingTopics = Math.max(0, manifest.topics.length - startedTopics)
    const weeksLeft = Math.max(1, Math.ceil(daysToExam / 7))
    const topicsPerWeek = remainingTopics > 0 ? Math.ceil(remainingTopics / weeksLeft) : 0
    const mockCadence = daysToExam <= 7 ? '2–3 short timed mocks this week' : daysToExam <= 21 ? '2 timed mocks per week' : '1 timed mock every weekend'
    return { startedTopics, remainingTopics, weeksLeft, topicsPerWeek, mockCadence }
  }, [manifest, progress, daysToExam])

  /** Balanced N-question practice sized to available minutes. */
  const startBalancedSession = async (totalCount: number, label: string, busyKey: string) => {
    if (!manifest || busyRef.current) return
    busyRef.current = true
    setBusyTask(busyKey)
    try {
      const existing = await getOpenSession()
      if (existing) {
        setConflictSession({ id: existing.id, mode: existing.mode })
        return
      }
      const qTarget = Math.ceil(totalCount / 2)
      const rTarget = Math.max(0, totalCount - qTarget)
      const qTopics = manifest.topics.filter(t => t.section === 'Quantitative Aptitude')
      const rTopics = manifest.topics.filter(t => t.section === 'Reasoning Aptitude')
      const qCount = Math.min(qTarget, qTopics.reduce((s, t) => s + t.files.reduce((a, f) => a + f.count, 0), 0))
      const rCount = Math.min(rTarget, rTopics.reduce((s, t) => s + t.files.reduce((a, f) => a + f.count, 0), 0))
      const qPools = qCount > 0 ? resolvePools(
        orderPoolsForAllocation(
          buildPoolCandidates(manifest, qTopics.map(t => t.key), ['easy', 'medium']),
          Math.floor(Math.random() * Math.max(1, qTopics.length)),
        ),
        qCount,
      ) : []
      const rPools = rCount > 0 ? resolvePools(
        orderPoolsForAllocation(
          buildPoolCandidates(manifest, rTopics.map(t => t.key), ['easy', 'medium']),
          Math.floor(Math.random() * Math.max(1, rTopics.length)),
        ),
        rCount,
      ) : []
      const snaps = await sampleSnapshotsFromPools(manifest, [...qPools, ...rPools], true, true)
      if (snaps.length === 0) {
        push({
          tone: 'danger',
          title: 'No questions available',
          description: 'Could not load questions for this set. Please try choosing a topic directly.',
        })
        return
      }
      const sess = await createSession({
        mode: 'practice',
        label,
        version: manifest.version,
        pools: [...qPools, ...rPools],
        shuffled: true,
        snapshots: snaps,
        durationMinutes: null,
        penaltyHundredths: 0,
      })
      navigate(`/practice/${sess.id}`)
    } catch (err) {
      push({
        tone: 'danger',
        title: 'Could not start session',
        description: describeStorageError(err),
      })
    } finally {
      setBusyTask(null)
      busyRef.current = false
    }
  }

  /** Balanced 10-question warm-up (5 Quantitative + 5 Reasoning). */
  const startBalancedWarmup = async (extraPractice = false) =>
    startBalancedSession(
      10,
      extraPractice ? 'Extra practice (5 Quant + 5 Reasoning)' : 'Balanced warm-up (5 Quant + 5 Reasoning)',
      'warmup',
    )

  /** Launch a specific resolved plan task using ONLY its remaining count and exact promised set. */
  const launchPlanTask = async (task: ResolvedPlanTask) => {
    if (!manifest || !attempts || !queue || busyRef.current) return
    busyRef.current = true
    setBusyTask(task.id)
    try {
      const existing = await getOpenSession()
      if (existing) {
        setConflictSession({ id: existing.id, mode: existing.mode })
        return
      }

      if (task.kind === 'revision') {
        const now = Date.now()
        const dueRows = queue.filter(q => now >= q.dueAt).sort((a, b) => a.dueAt - b.dueAt)
        const targetCount = Math.max(1, task.launchCount || dueRows.length)
        const snaps = (
          await Promise.all(dueRows.map(q => db.snapshots.get([q.ref.id, q.ref.sha256])))
        )
          .filter((s): s is Snapshot => Boolean(s))
          .slice(0, targetCount)
        if (snaps.length === 0) {
          navigate('/revision?tab=due')
          return
        }
        const sess = await createSession({
          mode: 'revision',
          label: `Due revision (${snaps.length} ${snaps.length === 1 ? 'question' : 'questions'})`,
          version: manifest.version,
          pools: [],
          shuffled: false,
          snapshots: snaps,
          durationMinutes: null,
          penaltyHundredths: 0,
        })
        navigate(`/practice/${sess.id}`)
        return
      }

      if (!task.topicKey) return
      const topic = manifest.topics.find(t => t.key === task.topicKey)
      if (!topic) return
      const level = task.difficulty ?? profile.preferredDifficulty ?? 'easy'
      const count = Math.max(1, task.launchCount)
      const cands = buildPoolCandidates(manifest, [topic.key], [level])
      const cap = cands.reduce((s, c) => s + c.capacity, 0)
      if (cap === 0) {
        navigate(`/topics/${topic.key}`)
        return
      }
      // Prefer unattempted questions in this topic & difficulty
      const attemptedSet = new Set(
        attempts.filter(a => a.correct !== null && a.ref.topicKey === topic.key && a.ref.difficulty === level).map(a => a.ref.id),
      )
      const fullPools = resolvePools(orderPoolsForAllocation(cands), cap)
      const allSnaps = await sampleSnapshotsFromPools(manifest, fullPools, true, false)
      const fresh = allSnaps.filter(s => !attemptedSet.has(s.ref.id))
      const chosen = (fresh.length >= count ? fresh : [...fresh, ...allSnaps.filter(s => attemptedSet.has(s.ref.id))]).slice(0, count)
      if (chosen.length === 0) {
        push({
          tone: 'danger',
          title: 'No questions available',
          description: 'Open the topic directly to pick another difficulty level.',
        })
        return
      }
      const levelLabel = level === 'easy' ? 'Easy' : level === 'medium' ? 'Medium' : 'Hard'
      const sess = await createSession({
        mode: 'practice',
        label: `${topic.topic} · ${levelLabel}`,
        version: manifest.version,
        pools: resolvePools(orderPoolsForAllocation(cands), chosen.length),
        shuffled: true,
        snapshots: chosen,
        durationMinutes: null,
        penaltyHundredths: 0,
      })
      navigate(`/practice/${sess.id}`)
    } catch (err) {
      push({
        tone: 'danger',
        title: 'Could not launch session',
        description: describeStorageError(err),
      })
    } finally {
      setBusyTask(null)
      busyRef.current = false
    }
  }

  // Neutral loading state while IndexedDB resolves so returning students never see a first-visit flash
  if (!localLoaded || (catLoading && !manifest)) {
    return (
      <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading your study workspace">
        <SkeletonCard lines={2} />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8">
            <SkeletonCard lines={4} />
          </div>
          <div className="lg:col-span-4">
            <SkeletonCard lines={4} />
          </div>
        </div>
      </div>
    )
  }

  const hasSubmittedWork = (sessions ?? []).some(s => s.status === 'submitted' && s.items.length > 0)
  const isNewStudent = totalDistinct === 0 && !openSession && !hasSubmittedWork
  const greetingName = profile.name?.trim()
  const greetingText = greetingName ? `${getGreeting()}, ${greetingName}` : getGreeting()

  // =========================================================================
  // FIRST VISIT — One Clear Decision Above the Fold
  // =========================================================================
  if (isNewStudent) {
    return (
      <div className="space-y-8">
        {stale && (
          <Banner tone="warning" title="Using saved question bank">
            Could not refresh right now ({error}). You can practice normally with your saved copy.
          </Banner>
        )}
        {!manifest && error && (
          <Banner tone="danger" title="Questions unavailable" action={<Button size="sm" onClick={retry}>Retry</Button>}>
            {error}
          </Banner>
        )}

        <section className="hero-card notebook-paper px-5 py-7 sm:p-10 lg:p-12 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
          <div className="lg:col-span-7 space-y-5">
            {manifest && (
              <p className="text-[13px] font-semibold text-[var(--muted)] m-0 tabular-nums">
                {manifest.total.toLocaleString()} questions · {manifest.topics.length} topics · Progress saved on this device
              </p>
            )}
            <h1 className="text-3xl sm:text-[2.5rem] font-extrabold text-[var(--ink)] leading-[1.12] tracking-tight m-0">
              Start with 10 questions.
            </h1>
            <p className="text-base text-[var(--muted)] m-0 max-w-lg leading-relaxed">
              5 Quantitative · 5 Reasoning · Untimed · Explanations after each answer.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                variant="primary"
                size="lg"
                className="brand-button border-0 min-h-[48px] px-6"
                disabled={!manifest}
                loading={busyTask === 'warmup'}
                onClick={() => startBalancedWarmup(false)}
              >
                <Play size={16} fill="currentColor" aria-hidden="true" />
                <span>Start warm-up</span>
              </Button>
              <Link
                to="/topics"
                className="btn-touch min-h-[48px] inline-flex items-center justify-center gap-2 px-5 rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline transition-colors"
              >
                <span>Choose a topic</span>
              </Link>
            </div>
            {!profile.onboardingCompleted && (
              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--action)] hover:underline cursor-pointer bg-transparent border-0 px-0 py-2 min-h-[44px]"
              >
                <span>Personalize your goal &amp; exam date</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="lg:col-span-5 flex justify-center">
            <HeroIllustration mode="intro" compact className="w-full max-w-[300px] lg:max-w-[360px]" />
          </div>
        </section>

        <OnboardingModal
          open={onboardingOpen}
          onClose={closeOnboarding}
          onComplete={() => {
            setOnboardingOpen(false)
            push({ tone: 'success', title: 'Preferences saved', description: 'Saved locally on this device.' })
          }}
        />
      </div>
    )
  }

  // =========================================================================
  // RETURNING STUDENT — Executive Study Overview + 12-Col Focus & Daily Plan
  // =========================================================================
  const dailyGoal = planResult?.dailyGoal ?? settings.dailyGoal
  const distinctToday = planResult?.distinctSolvedToday ?? todayStats.uniqueToday
  const goalRemaining = planResult?.goalRemaining ?? Math.max(0, dailyGoal - distinctToday)
  const goalMet = Boolean(planResult?.goalMet)
  const dailyPct = dailyGoal > 0 ? Math.min(100, Math.round((100 * distinctToday) / dailyGoal)) : 0
  const weeklyGoal = profile.weeklyGoal
  const weeklyPct = weeklyGoal > 0 ? Math.min(100, Math.round((100 * weeklySolved) / weeklyGoal)) : 0
  const nextTask = planResult?.nextTask ?? null
  const dueRevisionTotal = planResult?.dueRevisionTotal ?? 0
  const planTasks = planResult?.tasks ?? []

  // Show remaining tasks in the 4-col sidebar without repeating the hero focus task at full size
  const focusTaskId = !openSession && nextTask ? nextTask.id : null
  const sidebarTasks = planTasks.filter(t => t.id !== focusTaskId)

  const weakTopics = progress?.weakTopics.slice(0, 3) ?? []
  const topWeak = weakTopics[0] ?? null
  const primaryInsight = topWeak
    ? {
        heading: 'Priority: Weak topic',
        text: `${topWeak.topicName} is at ${Math.round(topWeak.mastery)}% mastery across ${topWeak.n} solved.`,
        cta: 'Practice topic',
        to: `/topics/${topWeak.topicKey}`,
      }
    : dueRevisionTotal > 0
      ? {
          heading: 'Priority: Due revision',
          text: `${dueRevisionTotal} missed ${dueRevisionTotal === 1 ? 'question is' : 'questions are'} due in spaced repetition.`,
          cta: 'Open revision',
          to: '/revision?tab=due',
        }
      : {
          heading: 'Keep building coverage',
          text: `${totalDistinct.toLocaleString()} of ${manifest?.total.toLocaleString() ?? '—'} unique questions practiced so far.`,
          cta: 'Browse topics',
          to: '/topics',
        }

  const openSessionRoute = openSession ? sessionRoute(openSession.id, openSession.mode) : ''
  const totalTopicCount = manifest?.topics.length ?? 0

  return (
    <div className="space-y-6">
      {/* Compact Greeting, Exam Countdown & Streak */}
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pb-4 border-b border-[var(--line)]">
        <div className="space-y-0.5 min-w-0">
          <h1 className="text-2xl sm:text-[1.75rem] font-extrabold text-[var(--ink)] tracking-tight m-0">
            {greetingText}
          </h1>
          <p className="text-[14px] text-[var(--muted)] tabular-nums m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span>
              {goalMet
                ? `${distinctToday} unique ${distinctToday === 1 ? 'question' : 'questions'} today · Daily goal met`
                : `${distinctToday} of ${dailyGoal} today · ${goalRemaining} remaining`}
            </span>
            {daysToExam !== null && daysToExam >= 0 && (
              <span>· {daysToExam === 0 ? 'Exam day' : `${daysToExam} days to exam`}</span>
            )}
            {roadmap && (
              <button
                type="button"
                onClick={() => setRoadmapOpen(true)}
                className="font-semibold text-[var(--action)] hover:underline cursor-pointer bg-transparent border-0 px-1 py-0.5 min-h-[36px] text-[14px]"
              >
                · View roadmap
              </button>
            )}
          </p>
        </div>
        {daily.streak > 0 && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] text-[13px] font-semibold text-[var(--ink)] tabular-nums shrink-0">
            <Flame size={15} className="text-[var(--warning)]" aria-hidden="true" />
            {daily.streak}-day streak
          </span>
        )}
      </header>

      {stale && (
        <Banner tone="warning" title="Using saved question bank">
          Could not refresh right now ({error}). Studying continues safely with your saved copy.
        </Banner>
      )}

      {/* Compact Real-Data KPI Strip */}
      <section aria-label="Study snapshot" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
        <div className="surface-card p-4 space-y-2">
          <div className="text-[12px] font-semibold text-[var(--muted)]">Today&apos;s target</div>
          <div className="text-xl font-bold text-[var(--ink)] leading-tight">
            {distinctToday} <span className="text-sm font-medium text-[var(--muted)]">/ {dailyGoal}</span>
          </div>
          <div className="progress-track !h-[5px]">
            <div className="progress-fill bg-[var(--action)]" style={{ width: `${dailyPct}%` }} />
          </div>
        </div>

        <div className="surface-card p-4 space-y-2">
          <div className="text-[12px] font-semibold text-[var(--muted)]">Weekly progress</div>
          <div className="text-xl font-bold text-[var(--ink)] leading-tight">
            {weeklySolved} <span className="text-sm font-medium text-[var(--muted)]">/ {weeklyGoal}</span>
          </div>
          <div className="progress-track !h-[5px]">
            <div className="progress-fill bg-[var(--progress-accent)]" style={{ width: `${weeklyPct}%` }} />
          </div>
        </div>

        <Link
          to="/revision?tab=due"
          className="surface-card card-interactive card-lift p-4 space-y-1 no-underline block"
        >
          <div className="text-[12px] font-semibold text-[var(--muted)]">Due revision</div>
          <div className={`text-xl font-bold leading-tight ${dueRevisionTotal > 0 ? 'text-[var(--danger)]' : 'text-[var(--success)]'}`}>
            {dueRevisionTotal}
          </div>
          <div className="text-[12px] text-[var(--muted)]">
            {dueRevisionTotal > 0 ? 'Ready to review now' : 'All caught up'}
          </div>
        </Link>

        {recentSessionSummary ? (
          <Link
            to={`/results/${recentSessionSummary.id}`}
            className="surface-card card-interactive card-lift p-4 space-y-1 no-underline block"
          >
            <div className="text-[12px] font-semibold text-[var(--muted)]">Recent session</div>
            <div className="text-xl font-bold text-[var(--ink)] leading-tight">
              {recentSessionSummary.accText}
            </div>
            <div className="text-[12px] text-[var(--muted)] truncate" title={recentSessionSummary.label}>
              {recentSessionSummary.right}/{recentSessionSummary.answered} · {recentSessionSummary.label}
            </div>
          </Link>
        ) : (
          <div className="surface-card p-4 space-y-1">
            <div className="text-[12px] font-semibold text-[var(--muted)]">Recent session</div>
            <div className="text-xl font-bold text-[var(--ink)] leading-tight">—</div>
            <div className="text-[12px] text-[var(--muted)]">Finish a session to track</div>
          </div>
        )}
      </section>

      {/* 12-Column Primary Workspace: Focus (8) + Daily Plan (4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch">
        {/* 8-Column Focus Area */}
        <section className="lg:col-span-8 hero-card notebook-paper p-5 sm:p-7 flex flex-col justify-between gap-5">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-5 items-center">
            <div className="space-y-2 min-w-0">
              {openSession ? (
                <>
                  <p className="text-[13px] font-semibold text-[var(--action)] m-0">
                    {openSession.deadlineAt !== null ? 'Timed test in progress' : 'Continue where you left off'}
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold text-[var(--ink)] leading-snug m-0 break-words">
                    Resume {openSession.label}
                  </h2>
                  <p className="text-[14px] text-[var(--muted)] m-0 tabular-nums">
                    Question {openSession.cursor + 1} of {openSession.items.length} ·{' '}
                    {openSession.deadlineAt !== null
                      ? 'Your exam clock is still running. Return to submit your answers.'
                      : 'Your progress and drafts are saved on this device.'}
                  </p>
                </>
              ) : nextTask ? (
                <>
                  <p className="text-[13px] font-semibold text-[var(--action)] m-0">
                    {nextTask.kind === 'revision' ? 'Revision due' : 'Recommended next practice'}
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold text-[var(--ink)] leading-snug m-0 break-words">
                    {nextTask.kind === 'revision'
                      ? `Revise ${nextTask.launchCount} missed ${nextTask.launchCount === 1 ? 'question' : 'questions'}`
                      : nextTask.title}
                  </h2>
                  <p className="text-[14px] text-[var(--muted)] m-0">
                    {nextTask.reason}
                    {nextTask.overflowRemaining && nextTask.overflowRemaining > 0
                      ? ` ${nextTask.overflowRemaining} more left toward today's goal after this set.`
                      : ''}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[13px] font-semibold text-[var(--success)] m-0">
                    Daily target reached
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold text-[var(--ink)] leading-snug m-0">
                    Today&apos;s goal complete
                  </h2>
                  <p className="text-[14px] text-[var(--muted)] tabular-nums m-0">
                    {distinctToday} unique {distinctToday === 1 ? 'question' : 'questions'} answered
                    {todayStats.accuracy !== null ? ` · ${todayStats.accuracy}% accuracy today.` : '.'}
                    {' '}You have a clean stopping point—or take an optional extra set.
                  </p>
                </>
              )}
            </div>

            <div className="hidden sm:block shrink-0">
              <HeroIllustration
                mode={!openSession && !nextTask && goalMet ? 'complete' : 'progress'}
                completedCount={planResult?.completedCheckpoints ?? 0}
                totalCount={planResult?.totalCheckpoints ?? 3}
                compact
                className="w-[164px]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {openSession ? (
              <Link
                to={openSessionRoute}
                className="btn-touch brand-button min-h-[46px] inline-flex items-center justify-center gap-2 px-5 rounded-xl text-sm font-semibold no-underline"
              >
                <Play size={15} fill="currentColor" aria-hidden="true" />
                <span>{openSession.deadlineAt !== null ? 'Resume exam' : 'Resume practice'}</span>
              </Link>
            ) : nextTask ? (
              <Button
                variant="primary"
                size="lg"
                className="brand-button border-0 min-h-[46px]"
                loading={busyTask === nextTask.id}
                onClick={() => launchPlanTask(nextTask)}
              >
                {nextTask.kind === 'revision' ? (
                  <RotateCcw size={15} aria-hidden="true" />
                ) : (
                  <Play size={15} fill="currentColor" aria-hidden="true" />
                )}
                <span>
                  {nextTask.kind === 'revision'
                    ? `Revise ${nextTask.launchCount} due`
                    : `Start ${nextTask.launchCount} ${nextTask.launchCount === 1 ? 'question' : 'questions'}`}
                </span>
              </Button>
            ) : (
              <Button
                variant="primary"
                size="lg"
                className="brand-button border-0 min-h-[46px]"
                loading={busyTask === 'warmup'}
                onClick={() => startBalancedWarmup(true)}
              >
                <Play size={15} fill="currentColor" aria-hidden="true" />
                <span>Extra 10-question set</span>
              </Button>
            )}

            <Link
              to="/topics"
              className="btn-touch min-h-[46px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline"
            >
              <span>Browse topics</span>
            </Link>
          </div>
        </section>

        {/* 4-Column Compact Daily Plan */}
        <aside className="lg:col-span-4 flex flex-col justify-between gap-4 surface-card p-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--line)]">
              <h2 className="text-[15px] font-bold text-[var(--ink)] m-0">Daily plan</h2>
              <span className="text-[13px] text-[var(--muted)] tabular-nums">
                {planTasks.filter(t => t.done).length}/{planTasks.length} done
              </span>
            </div>

            {sidebarTasks.length === 0 ? (
              <p className="text-[13px] text-[var(--muted)] m-0 py-2">
                {nextTask
                  ? 'Your remaining planned set is highlighted in focus.'
                  : 'All planned tasks are complete for today.'}
              </p>
            ) : (
              <ul className="list-none p-0 m-0 divide-y divide-[var(--line)]">
                {sidebarTasks.map(task => (
                  <li key={task.id} className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className={`text-[14px] font-semibold leading-snug ${task.done ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}>
                        {task.done && <Check size={14} className="inline mr-1 text-[var(--success)] align-[-2px]" aria-hidden="true" />}
                        <span>{task.title}</span>
                      </div>
                      <div className="text-[13px] text-[var(--muted)] tabular-nums">
                        {task.completedCount}/{task.targetCount}
                        {task.kind === 'revision' && !task.done ? ' · Spaced review' : ''}
                      </div>
                    </div>
                    {!task.done && task.eligible && (
                      <button
                        type="button"
                        disabled={busyTask !== null}
                        onClick={() => launchPlanTask(task)}
                        className="btn-touch px-3 rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] hover:border-[var(--action)] hover:text-[var(--action)] text-[13px] font-semibold text-[var(--ink)] cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        {task.kind === 'revision' ? 'Revise' : 'Start'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="pt-3 border-t border-[var(--line)]">
            <Link
              to="/mock"
              className="flex items-center justify-between gap-2 py-2 min-h-[44px] text-[13px] font-semibold text-[var(--ink)] hover:text-[var(--action)] no-underline"
            >
              <span className="inline-flex items-center gap-2">
                <Clock size={15} className="text-[var(--muted)]" aria-hidden="true" />
                <span>Optional timed mock · 60 min</span>
              </span>
              <ArrowRight size={15} className="text-[var(--muted)] shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </aside>
      </div>

      {/* Available-time selector */}
      <section className="surface-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-[15px] font-bold text-[var(--ink)] m-0 flex items-center gap-2">
            <Clock size={16} className="text-[var(--action)] shrink-0" aria-hidden="true" />
            <span>Practice by available time</span>
          </h2>
          <p className="text-[13px] text-[var(--muted)] m-0 tabular-nums">
            Estimate: ~{paceEstimate.secPerQ} s/Q ({paceEstimate.source}). Balanced Quant &amp; Reasoning set.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex flex-wrap rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] p-0.5" role="group" aria-label="Available minutes">
            {([5, 10, 15, 30] as const).map(mins => (
              <button
                key={mins}
                type="button"
                aria-pressed={timeMinutes === mins}
                onClick={() => {
                  setTimeMinutes(mins)
                  setTimeCountOverride(null)
                  setTimeCountDraft(null)
                }}
                className={`px-3 min-h-[44px] min-w-[44px] rounded-lg text-[13px] font-semibold tabular-nums cursor-pointer border-0 transition-colors ${
                  timeMinutes === mins
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-xs)]'
                    : 'bg-transparent text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {mins}m
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-1.5 text-[13px] text-[var(--muted)] tabular-nums">
            <input
              type="number"
              aria-label="Question count for timed practice"
              min={2}
              max={40}
              value={displayedTimeDraft}
              onChange={e => {
                const raw = e.target.value
                setTimeCountDraft(raw)
                const v = Math.floor(Number(raw))
                if (raw.trim() !== '' && Number.isFinite(v) && v >= 2 && v <= 40) {
                  setTimeCountOverride(v)
                }
              }}
              onBlur={commitTimeCountDraft}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  commitTimeCountDraft()
                  e.currentTarget.blur()
                }
              }}
              className="w-16 min-h-[44px] px-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] font-semibold text-center"
            />
            <span>Q</span>
          </label>
          <Button
            size="sm"
            variant={!openSession ? 'primary' : 'secondary'}
            className="min-h-[44px]"
            loading={busyTask === 'time-set'}
            disabled={busyTask !== null || !manifest}
            onClick={() => {
              const finalCount = (() => {
                if (timeCountDraft !== null) {
                  const v = Math.floor(Number(timeCountDraft.trim()))
                  if (Number.isFinite(v) && v >= 2 && v <= 40) return v
                }
                return effectiveTimeCount
              })()
              void startBalancedSession(
                finalCount,
                `${timeMinutes}-min focused set (${finalCount} Q)`,
                'time-set',
              )
            }}
          >
            Start {effectiveTimeCount} Q
          </Button>
        </div>
      </section>

      {/* Quiet Weekly Trend & Recommendations */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-3 border-t border-[var(--line)]">
        <div className="lg:col-span-7 space-y-3 pt-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-bold text-[var(--ink)] m-0">Last 7 days</h2>
            <span className="text-[13px] text-[var(--muted)] tabular-nums">
              {weeklySolved} solved · Weekly target {weeklyGoal}
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2 items-end min-h-[116px] pt-2">
            {weekBars.map(b => {
              const pct = b.count > 0 ? Math.max(14, Math.round((100 * b.count) / maxWeekBar)) : 6
              const isToday = b.day === activeDay
              return (
                <div key={b.day} className="flex flex-col items-center gap-1 h-full justify-end min-w-0">
                  <span className={`text-[12px] tabular-nums leading-none ${b.count > 0 ? 'font-semibold text-[var(--ink)]' : 'text-[var(--muted)]'}`}>
                    {b.count}
                  </span>
                  <div className="w-full h-[64px] flex items-end justify-center">
                    <div
                      className={`w-full max-w-[34px] rounded-t-md transition-all ${
                        b.count === 0
                          ? 'bg-[var(--line)]'
                          : isToday
                            ? 'bg-[var(--progress-accent)]'
                            : 'bg-[var(--action)]/50'
                      }`}
                      style={{ height: `${pct}%` }}
                      title={`${b.day}: ${b.count} unique questions`}
                      aria-hidden="true"
                    />
                  </div>
                  <span className={`text-[12px] sm:text-[13px] tabular-nums truncate max-w-full ${isToday ? 'font-bold text-[var(--ink)]' : 'text-[var(--muted)]'}`}>
                    {b.shortLabel}
                    <span className="sr-only"> ({b.count} solved)</span>
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        <div className="lg:col-span-5 pt-2 flex flex-col justify-between gap-4 lg:border-l lg:border-[var(--line)] lg:pl-6">
          <div className="space-y-2">
            <h2 className="text-[15px] font-bold text-[var(--ink)] m-0">{primaryInsight.heading}</h2>
            <p className="text-[14px] text-[var(--muted)] m-0 leading-relaxed">{primaryInsight.text}</p>
            <Link
              to={primaryInsight.to}
              className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[var(--action)] hover:underline no-underline min-h-[44px]"
            >
              <span>{primaryInsight.cta}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
            {weakTopics.length > 1 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {weakTopics.slice(1).map(wt => (
                  <Link
                    key={wt.topicKey}
                    to={`/topics/${wt.topicKey}`}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[12px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] no-underline"
                  >
                    <span>{wt.topicName}</span>
                    <span className="text-[var(--muted)] tabular-nums">{Math.round(wt.mastery)}%</span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] pt-2 border-t border-[var(--line)]">
            <Link to="/analytics" className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)] hover:text-[var(--action)] no-underline min-h-[44px]">
              <BarChart3 size={14} className="text-[var(--muted)]" aria-hidden="true" />
              Analytics
            </Link>
            <Link to="/analytics#achievements" className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)] hover:text-[var(--action)] no-underline min-h-[44px]">
              <Award size={14} className="text-[var(--muted)]" aria-hidden="true" />
              Achievements ({unlockedCount}/{achievements.length})
            </Link>
            <Link to="/builder" className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)] hover:text-[var(--action)] no-underline min-h-[44px]">
              Test Builder
            </Link>
            {!roadmap && (
              <Link to="/settings" className="inline-flex items-center gap-1.5 font-medium text-[var(--muted)] hover:text-[var(--ink)] no-underline min-h-[44px]">
                Set exam date
              </Link>
            )}
          </div>
        </div>
      </section>

      {roadmap && (
        <Dialog
          open={roadmapOpen}
          title="Your study roadmap"
          description={`Adjustable local plan for your exam in ${daysToExam} ${daysToExam === 1 ? 'day' : 'days'} (${profile.examDate}).`}
          onClose={closeRoadmap}
          footer={
            <>
              <Link
                to="/settings"
                className="btn-touch inline-flex items-center px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline"
              >
                Adjust date &amp; goal
              </Link>
              <Button variant="primary" onClick={closeRoadmap}>Done</Button>
            </>
          }
        >
          <div className="space-y-4 text-[14px]">
            <div className="grid grid-cols-2 gap-3 tabular-nums">
              <div className="p-3 rounded-xl bg-[var(--surface-alt)]">
                <div className="text-[12px] text-[var(--muted)]">Topics started</div>
                <div className="text-lg font-bold text-[var(--ink)]">
                  {roadmap.startedTopics} / {totalTopicCount || roadmap.startedTopics}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--surface-alt)]">
                <div className="text-[12px] text-[var(--muted)]">New topics / week</div>
                <div className="text-lg font-bold text-[var(--ink)]">
                  {roadmap.remainingTopics === 0 ? 'All started' : `~${roadmap.topicsPerWeek} / week`}
                </div>
              </div>
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-[var(--muted)] m-0">
              <li><strong className="text-[var(--ink)]">Daily target:</strong> {settings.dailyGoal} unique questions (~{Math.ceil((settings.dailyGoal * paceEstimate.secPerQ) / 60)} min at your current pace).</li>
              <li><strong className="text-[var(--ink)]">Revision cadence:</strong> Clear due items first each day before starting new topics.</li>
              <li><strong className="text-[var(--ink)]">Mock tests:</strong> {roadmap.mockCadence}.</li>
            </ul>
            <p className="text-[12px] text-[var(--muted)] m-0">
              This roadmap is a simple pacing guide calculated on your device — it does not predict or guarantee exam scores.
            </p>
          </div>
        </Dialog>
      )}

      <Dialog
        open={conflictSession !== null}
        title="You already have an open session"
        description="Finish or resume your active session before starting a new one."
        onClose={closeConflict}
        footer={
          <>
            <Button variant="secondary" onClick={closeConflict}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (conflictSession) navigate(sessionRoute(conflictSession.id, conflictSession.mode))
              }}
            >
              Resume active session
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--muted)] m-0">
          Keeping one open session at a time ensures your progress and timers stay accurate.
        </p>
      </Dialog>
    </div>
  )
}
