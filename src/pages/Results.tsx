import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, FileText, Printer, RotateCcw, TrendingDown, TrendingUp } from 'lucide-react'
import type { AttemptRecord, Difficulty, TestSession } from '../domain/models.ts'
import { db } from '../store/db.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import { createSession, describeStorageError } from '../store/repository.ts'
import { formatDateTime, formatElapsed } from '../utils/dates.ts'
import { diffLabel, formatMarks, formatPct, modeLabel } from '../utils/format.ts'
import { HeroIllustration } from '../components/HeroIllustration.tsx'
import { SimilarQuestionsButton } from '../components/SimilarQuestionsPanel.tsx'
import { Button } from '../components/Button.tsx'
import { EmptyState, SkeletonCard } from '../components/Status.tsx'
import { useToast } from '../components/Toast.tsx'

function isComparableSession(current: TestSession, candidate: TestSession): boolean {
  if (candidate.id === current.id || candidate.status !== 'submitted') return false
  if (candidate.mode !== current.mode) return false
  if (Boolean(candidate.deadlineAt) !== Boolean(current.deadlineAt)) return false
  if (candidate.penaltyHundredths !== current.penaltyHundredths) return false

  // Compare question count within ±20% or ±2 items
  const curLen = current.items.length
  const candLen = candidate.items.length
  const maxGap = Math.max(2, Math.round(curLen * 0.2))
  if (Math.abs(candLen - curLen) > maxGap) return false

  // Compare section mix (Quant-only vs Reasoning-only vs Mixed)
  const secSet = (s: TestSession) => {
    const hasQ = s.items.some(i => i.ref.topicKey.startsWith('q-'))
    const hasR = s.items.some(i => i.ref.topicKey.startsWith('r-'))
    return `${hasQ ? 'Q' : ''}${hasR ? 'R' : ''}`
  }
  if (secSet(current) !== secSet(candidate)) return false

  // Compare difficulty set overlap
  const curDiffs = new Set(current.items.map(i => i.ref.difficulty))
  const candDiffs = new Set(candidate.items.map(i => i.ref.difficulty))
  if (curDiffs.size !== candDiffs.size) return false
  for (const d of curDiffs) if (!candDiffs.has(d)) return false

  return true
}

export default function Results() {
  const { sessionId } = useParams()
  const navigate = useNavigate()
  const { manifest } = useCatalog()
  const { push } = useToast()
  const [retrying, setRetrying] = useState(false)

  const session = useLiveQuery(
    async () => (sessionId ? db.sessions.get(sessionId) : undefined),
    [sessionId],
  )
  const attempts = useLiveQuery(
    async () => (sessionId ? db.attempts.where('sessionId').equals(sessionId).toArray() : []),
    [sessionId],
    [],
  )
  const allSubmitted = useLiveQuery(
    async () => db.sessions.where('status').equals('submitted').toArray(),
    [],
    [],
  )
  const allAttempts = useLiveQuery(() => db.attempts.toArray(), [], [])

  const topicNameMap = useMemo(
    () => new Map(manifest?.topics.map(t => [t.key, t.topic]) ?? []),
    [manifest],
  )

  const summary = useMemo(() => {
    let correct = 0
    let wrong = 0
    let blank = 0
    let marksH = 0
    let totalActiveMs = 0
    let markedCount = 0
    const bySec = {
      'Quantitative Aptitude': { c: 0, w: 0, b: 0, marksH: 0 },
      'Reasoning Aptitude': { c: 0, w: 0, b: 0, marksH: 0 },
    }
    const byDiff: Record<Difficulty, { c: number; w: number; b: number; ms: number }> = {
      easy: { c: 0, w: 0, b: 0, ms: 0 },
      medium: { c: 0, w: 0, b: 0, ms: 0 },
      hard: { c: 0, w: 0, b: 0, ms: 0 },
    }
    const byTopic = new Map<string, { c: number; w: number; b: number; ms: number }>()
    const wrongRefs: AttemptRecord[] = []

    for (const a of attempts) {
      totalActiveMs += a.activeMs
      marksH += a.marksHundredths
      const secKey = a.ref.topicKey.startsWith('q-') ? 'Quantitative Aptitude' : 'Reasoning Aptitude'
      const bd = byDiff[a.ref.difficulty]
      let bt = byTopic.get(a.ref.topicKey)
      if (!bt) {
        bt = { c: 0, w: 0, b: 0, ms: 0 }
        byTopic.set(a.ref.topicKey, bt)
      }
      if (a.correct === null) {
        blank++
        bySec[secKey].b++
        bd.b++
        bt.b++
      } else {
        bd.ms += a.activeMs
        bt.ms += a.activeMs
        if (a.correct) {
          correct++
          bySec[secKey].c++
          bd.c++
          bt.c++
        } else {
          wrong++
          bySec[secKey].w++
          bd.w++
          bt.w++
          wrongRefs.push(a)
        }
      }
      bySec[secKey].marksH += a.marksHundredths
    }
    if (session) {
      markedCount = session.items.filter(it => it.marked).length
    }
    const answered = correct + wrong
    const accuracyVal = answered > 0 ? (100 * correct) / answered : 0

    const topicRows = Array.from(byTopic.entries())
      .map(([key, v]) => ({
        key,
        name: topicNameMap.get(key) ?? key,
        ...v,
        answered: v.c + v.w,
        acc: v.c + v.w > 0 ? (100 * v.c) / (v.c + v.w) : null,
      }))
      .sort((a, b) => (a.acc ?? 101) - (b.acc ?? 101))

    return {
      correct,
      wrong,
      blank,
      answered,
      total: attempts.length,
      marksH,
      totalActiveMs,
      avgActiveMs: answered > 0 ? totalActiveMs / answered : 0,
      markedCount,
      bySec,
      byDiff,
      topicRows,
      wrongRefs,
      accuracyVal,
    }
  }, [attempts, session, topicNameMap])

  // Group mistakes by (topicKey, subtopic, difficulty) for targeted concept practice (#5)
  const mistakeGroups = useMemo(() => {
    const groups = new Map<
      string,
      { key: string; topicKey: string; topicName: string; subtopic: string; difficulty: Difficulty; count: number; rep: AttemptRecord }
    >()
    for (const a of summary.wrongRefs) {
      const k = `${a.ref.topicKey}||${a.subtopic}||${a.ref.difficulty}`
      const existing = groups.get(k)
      if (existing) existing.count++
      else {
        groups.set(k, {
          key: k,
          topicKey: a.ref.topicKey,
          topicName: topicNameMap.get(a.ref.topicKey) ?? a.ref.topicKey,
          subtopic: a.subtopic,
          difficulty: a.ref.difficulty,
          count: 1,
          rep: a,
        })
      }
    }
    return Array.from(groups.values()).sort((a, b) => b.count - a.count)
  }, [summary.wrongRefs, topicNameMap])

  const repSnaps = useLiveQuery(
    async () => {
      const pairs = await Promise.all(
        mistakeGroups.map(async g => {
          const snap = await db.snapshots.get([g.rep.ref.id, g.rep.ref.sha256])
          return [g.key, snap] as const
        }),
      )
      return new Map(pairs)
    },
    [mistakeGroups.map(g => `${g.rep.ref.id}:${g.rep.ref.sha256}`).join(',')],
  )

  const sessionItemIds = useMemo(
    () => new Set(session?.items.map(it => it.ref.id) ?? []),
    [session],
  )

  // Only compare truly comparable sessions (#8)
  const previousComparable = useMemo(() => {
    if (!session || !session.submittedAt) return null
    const priors = allSubmitted
      .filter(s => s.submittedAt !== null && s.submittedAt < session.submittedAt! && isComparableSession(session, s))
      .sort((a, b) => b.submittedAt! - a.submittedAt!)
    const prev = priors[0]
    if (!prev) return null
    const pa = allAttempts.filter(a => a.sessionId === prev.id && a.correct !== null)
    if (pa.length === 0) return null
    const pRight = pa.filter(a => a.correct).length
    const pAcc = (100 * pRight) / pa.length
    return {
      label: prev.label,
      answered: pa.length,
      accuracy: pAcc,
      deltaPp: summary.accuracyVal - pAcc,
    }
  }, [session, allSubmitted, allAttempts, summary.accuracyVal])

  // Concise personalized summary derived strictly from real session metrics
  const observation = useMemo(() => {
    if (summary.answered === 0) {
      return 'No questions were answered before submitting. Answer a few questions next time to see your strengths and pace.'
    }
    const strongest = summary.topicRows
      .filter(r => r.answered >= 2 && r.c > 0)
      .sort((a, b) => (b.acc ?? 0) - (a.acc ?? 0) || b.answered - a.answered)[0]
    const weakest = summary.topicRows.find(r => r.answered >= 1 && r.w > 0)
    const parts = [`You answered ${summary.correct} of ${summary.answered} correctly.`]
    if (strongest && summary.topicRows.length > 1 && strongest.acc !== null && strongest.acc >= 70) {
      parts.push(`${strongest.name} was your strongest topic (${strongest.c}/${strongest.answered}).`)
    }
    if (weakest) {
      parts.push(`${weakest.name} needs additional practice (${weakest.c}/${weakest.answered} right).`)
    } else if (summary.blank > 0) {
      parts.push(`${summary.blank} ${summary.blank === 1 ? 'question was' : 'questions were'} left blank.`)
    }
    return parts.join(' ')
  }, [summary])

  if (session === undefined) {
    return (
      <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading results">
        <SkeletonCard lines={4} />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
        </div>
      </div>
    )
  }

  if (!session) {
    return (
      <EmptyState
        headingAs="h1"
        title="Results not found"
        description="This session ID does not exist on this device."
        action={
          <Link to="/" className="btn-touch inline-flex items-center px-4 rounded-xl bg-[var(--action)] text-[var(--on-action)] text-sm font-semibold no-underline">
            Home
          </Link>
        }
      />
    )
  }

  if (session.status !== 'submitted') {
    const dest = session.mode === 'mock' || session.mode === 'custom' ? `/exam/${session.id}` : `/practice/${session.id}`
    return (
      <EmptyState
        headingAs="h1"
        title="Session still in progress"
        description="Submit this session to see scores and explanations."
        action={
          <Link to={dest} className="btn-touch inline-flex items-center px-4 rounded-xl bg-[var(--action)] text-[var(--on-action)] text-sm font-semibold no-underline">
            Return to session
          </Link>
        }
      />
    )
  }

  const handleRetryMisses = async () => {
    if (!summary.wrongRefs.length || retrying) return
    setRetrying(true)
    try {
      const snaps = await Promise.all(
        summary.wrongRefs.map(a => db.snapshots.get([a.ref.id, a.ref.sha256])),
      )
      const valid = snaps.filter((s): s is NonNullable<typeof s> => Boolean(s))
      if (valid.length === 0) {
        push({
          tone: 'warning',
          title: 'Questions unavailable',
          description: 'Saved snapshots for those missed items were not found on this device.',
        })
        return
      }
      const newSess = await createSession({
        mode: 'practice',
        label: `Retry misses · ${session.label}`,
        version: manifest?.version ?? session.version,
        pools: [],
        shuffled: false,
        snapshots: valid,
        durationMinutes: null,
        penaltyHundredths: 0,
      })
      navigate(`/practice/${newSess.id}`)
    } catch (err) {
      push({
        tone: 'danger',
        title: 'Could not start retry session',
        description: describeStorageError(err),
      })
    } finally {
      setRetrying(false)
    }
  }

  const isTimed = session.deadlineAt !== null
  const primaryReviewHref =
    summary.wrong > 0
      ? `/review/${session.id}/1?filter=wrong`
      : summary.blank > 0
        ? `/review/${session.id}/1?filter=blank`
        : `/review/${session.id}/1?filter=all`
  const primaryReviewLabel =
    summary.wrong > 0
      ? `Review ${summary.wrong} ${summary.wrong === 1 ? 'mistake' : 'mistakes'}`
      : summary.blank > 0
        ? `Review ${summary.blank} unattempted`
        : `Review answers (${summary.total})`

  const summaryLine = `${summary.correct} correct · ${summary.wrong} incorrect${summary.blank > 0 ? ` · ${summary.blank} blank` : ''} · Total ${formatElapsed(summary.totalActiveMs)}${summary.answered > 0 ? ` (avg ${formatElapsed(summary.avgActiveMs)}/Q)` : ''}`

  return (
    <div className="space-y-7 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <Link to="/" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--muted)] hover:text-[var(--ink)] no-underline min-h-[44px]">
          <ArrowLeft size={16} aria-hidden="true" /> Home
        </Link>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => window.print()}>
            <Printer size={14} aria-hidden="true" /> Print this result
          </Button>
          <Link
            to="/analytics/report"
            className="btn-touch inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline"
          >
            <FileText size={14} aria-hidden="true" /> Full report
          </Link>
        </div>
      </div>

      {/* Focused Learning Debrief Hero */}
      <section className="hero-card notebook-paper p-6 sm:p-9 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-8 space-y-4">
          <div className="space-y-1">
            <div className="text-[13px] font-semibold text-[var(--muted)]">
              {modeLabel(session.mode)} · {session.finish === 'timeout' ? 'Auto-submitted at time limit' : 'Completed'}{' '}
              {session.submittedAt ? `· ${formatDateTime(session.submittedAt)}` : ''}
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--ink)] m-0 leading-snug break-words">
              {session.label}
            </h1>
          </div>

          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 tabular-nums">
            <div className="text-4xl sm:text-5xl font-extrabold text-[var(--ink)] tracking-tight m-0">
              {formatMarks(summary.marksH)}
              <span className="text-2xl sm:text-3xl font-semibold text-[var(--muted)]"> / {summary.total}</span>
            </div>
            <span className="text-lg font-bold text-[var(--action)]">
              {formatPct(summary.correct, summary.answered)} accuracy
            </span>
          </div>

          <p className="text-[14px] text-[var(--muted)] m-0 tabular-nums">{summaryLine}</p>

          <p className="text-[15px] text-[var(--ink)] m-0 leading-relaxed max-w-xl">
            {observation}
          </p>

          {previousComparable && (
            <div
              className={`inline-flex flex-wrap items-center gap-1.5 text-[13px] font-semibold tabular-nums ${
                previousComparable.deltaPp >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'
              }`}
            >
              {previousComparable.deltaPp >= 0 ? <TrendingUp size={14} aria-hidden="true" /> : <TrendingDown size={14} aria-hidden="true" />}
              <span>
                {previousComparable.deltaPp >= 0 ? '+' : ''}
                {previousComparable.deltaPp.toFixed(1)} pp vs “{previousComparable.label}” ({previousComparable.answered} Q)
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2 no-print">
            <Link
              to={primaryReviewHref}
              className="btn-touch brand-button min-h-[46px] inline-flex items-center justify-center gap-2 px-5 rounded-xl text-sm font-semibold no-underline"
            >
              {primaryReviewLabel}
            </Link>
            {summary.wrong > 0 && (
              <Button variant="secondary" loading={retrying} onClick={handleRetryMisses} className="min-h-[46px]">
                <RotateCcw size={15} aria-hidden="true" /> Retry incorrect ({summary.wrong})
              </Button>
            )}
          </div>
        </div>

        <div className="hidden lg:flex lg:col-span-4 justify-center">
          <HeroIllustration mode="complete" completedCount={3} totalCount={3} className="w-full max-w-[260px]" />
        </div>
      </section>

      {/* Grouped Mistake Concepts for Targeted Similar Practice (#5) */}
      {mistakeGroups.length > 0 && (
        <section className="space-y-3 no-print">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--ink)] m-0">Practise weak concepts from this session</h2>
            <p className="text-[13px] text-[var(--muted)] m-0 mt-0.5">
              Choose a missed subtopic below to practise fresh matching questions at the same difficulty.
            </p>
          </div>
          <div className="surface-card divide-y divide-[var(--line)] px-4 sm:px-5">
            {mistakeGroups.map(g => {
              const snap = repSnaps?.get(g.key)
              const topic = manifest?.topics.find(t => t.key === g.topicKey)
              const file = topic?.files.find(f => f.difficulty === g.difficulty)
              const subTotal = file?.subtopics.find(([lbl]) => lbl === g.subtopic)?.[1] ?? 0
              const attInSub = new Set(
                allAttempts
                  .filter(a => a.correct !== null && a.ref.topicKey === g.topicKey && a.ref.difficulty === g.difficulty && a.subtopic === g.subtopic)
                  .map(a => a.ref.id),
              ).size
              const estFresh = Math.max(0, subTotal - attInSub)
              return (
                <div key={g.key} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[14px] font-bold text-[var(--ink)]">
                      {g.topicName} · {g.subtopic}
                    </div>
                    <div className="text-[13px] text-[var(--muted)] tabular-nums">
                      {g.count} {g.count === 1 ? 'mistake' : 'mistakes'} · {diffLabel(g.difficulty)}
                      {subTotal > 0 ? ` · ${estFresh} fresh available` : ''}
                    </div>
                  </div>
                  {snap && (
                    <SimilarQuestionsButton
                      manifest={manifest}
                      source={snap}
                      excludeIds={sessionItemIds}
                      label="Practise this concept"
                      variant="secondary"
                      size="sm"
                    />
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Relevant Session Context */}
      {(isTimed || session.penaltyHundredths > 0 || summary.markedCount > 0 || session.hiddenCount > 0) && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px] text-[var(--muted)] pb-4 border-b border-[var(--line)] tabular-nums">
          <span>Scoring: <strong className="text-[var(--ink)]">+1 right · {session.penaltyHundredths ? `−${(session.penaltyHundredths / 100).toFixed(2)}` : '0'} wrong</strong></span>
          {summary.markedCount > 0 && (
            <span><strong className="text-[var(--ink)]">{summary.markedCount}</strong> marked for review</span>
          )}
          {(isTimed || session.hiddenCount > 0) && (
            <span><strong className="text-[var(--ink)]">{session.hiddenCount}</strong> tab-switch {session.hiddenCount === 1 ? 'warning' : 'warnings'}</span>
          )}
        </div>
      )}

      {/* Flush Hairline Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="space-y-3">
          <h2 className="text-[16px] font-bold text-[var(--ink)] m-0">By difficulty</h2>
          <div className="divide-y divide-[var(--line)] border-t border-b border-[var(--line)] text-[14px] tabular-nums">
            {(['easy', 'medium', 'hard'] as const).map(lv => {
              const d = summary.byDiff[lv]
              const ans = d.c + d.w
              if (ans + d.b === 0) return null
              const pct = ans > 0 ? Math.round((100 * d.c) / ans) : 0
              return (
                <div key={lv} className="py-3 flex items-center justify-between gap-4">
                  <span className="font-semibold text-[var(--ink)]">{diffLabel(lv)}</span>
                  <div className="flex items-center gap-4">
                    <span className="text-[var(--muted)]">
                      {d.c}/{ans} right {d.b > 0 ? `(${d.b} blank)` : ''}
                    </span>
                    <span className="font-bold text-[var(--ink)] w-11 text-right">{ans > 0 ? `${pct}%` : '—'}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-[16px] font-bold text-[var(--ink)] m-0">By section</h2>
          <div className="overflow-x-auto border-t border-b border-[var(--line)]">
            <table className="w-full text-[14px] border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[var(--line)] text-[13px] text-[var(--muted)]">
                  <th scope="col" className="text-left py-2.5 pr-3 font-semibold">Section</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Right</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Wrong</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Blank</th>
                  <th scope="col" className="text-right py-2.5 pl-2 font-semibold">Marks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {(['Quantitative Aptitude', 'Reasoning Aptitude'] as const).map(sec => {
                  const s = summary.bySec[sec]
                  const tot = s.c + s.w + s.b
                  if (tot === 0) return null
                  return (
                    <tr key={sec}>
                      <td className="py-2.5 pr-3 font-semibold text-[var(--ink)]">{sec === 'Quantitative Aptitude' ? 'Quantitative' : 'Reasoning'}</td>
                      <td className="py-2.5 px-2 text-right text-[var(--success)] font-semibold">{s.c}</td>
                      <td className="py-2.5 px-2 text-right text-[var(--danger)] font-semibold">{s.w}</td>
                      <td className="py-2.5 px-2 text-right text-[var(--muted)]">{s.b}</td>
                      <td className="py-2.5 pl-2 text-right font-bold text-[var(--ink)]">{formatMarks(s.marksH)}/{tot}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Topic-wise table */}
      {summary.topicRows.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[16px] font-bold text-[var(--ink)] m-0">By topic</h2>
          <div className="overflow-x-auto border-t border-b border-[var(--line)]">
            <table className="w-full text-[14px] border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[var(--line)] text-[13px] text-[var(--muted)]">
                  <th scope="col" className="text-left py-2.5 pr-3 font-semibold">Topic</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Right / Answered</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Blank</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Avg time</th>
                  <th scope="col" className="text-right py-2.5 pl-2 font-semibold no-print">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {summary.topicRows.map(r => (
                  <tr key={r.key}>
                    <td className="py-2.5 pr-3 font-medium text-[var(--ink)]">{r.name}</td>
                    <td className="py-2.5 px-2 text-right font-semibold">{r.c}/{r.answered}</td>
                    <td className="py-2.5 px-2 text-right text-[var(--muted)]">{r.b}</td>
                    <td className="py-2.5 px-2 text-right text-[var(--muted)]">{r.answered > 0 ? formatElapsed(r.ms / r.answered) : '—'}</td>
                    <td className="py-2.5 pl-2 text-right no-print">
                      <Link to={`/topics/${r.key}`} className="inline-flex items-center min-h-[44px] px-1 text-[var(--action)] font-semibold hover:underline no-underline">
                        Practice
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Secondary Review & Genuine Similar Test Action (#4) */}
      <div className="flex flex-wrap gap-2.5 pt-2 no-print">
        <Link
          to={`/review/${session.id}/1?filter=all`}
          className="btn-touch inline-flex items-center px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[14px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline"
        >
          Review all ({summary.total})
        </Link>
        {summary.blank > 0 && (
          <Link
            to={`/review/${session.id}/1?filter=blank`}
            className="btn-touch inline-flex items-center px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[14px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline"
          >
            Review unattempted ({summary.blank})
          </Link>
        )}
        {summary.markedCount > 0 && (
          <Link
            to={`/review/${session.id}/1?filter=marked`}
            className="btn-touch inline-flex items-center px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[14px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline"
          >
            Review marked ({summary.markedCount})
          </Link>
        )}
        <Link
          to={`/builder?from=${session.id}`}
          className="btn-touch inline-flex items-center px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[14px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline"
        >
          Create similar test
        </Link>
        <Link
          to="/analytics"
          className="btn-touch inline-flex items-center px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[14px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline"
        >
          View analytics
        </Link>
      </div>
    </div>
  )
}
