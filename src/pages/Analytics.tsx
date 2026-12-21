import { Component, lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  AlertCircle,
  ArrowRight,
  Award,
  Compass,
  Flame,
  Footprints,
  Info,
  PenTool,
  Printer,
  RotateCcw,
  Search,
  Target,
  Trophy,
} from 'lucide-react'
import type { AttemptRecord, Mode, Section } from '../domain/models.ts'
import { MISTAKE_CATEGORIES, MISTAKE_META } from '../domain/extended.ts'
import { db } from '../store/db.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import {
  computeAllTimeProgress,
  computeDailyActivity,
  computeSubtopicHeatmap,
  computeSummaryStats,
  filterAttempts,
} from '../features/analytics/aggregate.ts'
import { evaluateAchievements, type Achievement } from '../features/achievements/achievements.ts'
import { ActivityHeatmap } from '../features/dashboard/DailyPlan.tsx'
import { addDaysLocal, computeStreak, formatDateTime, formatElapsed, localDay } from '../utils/dates.ts'
import { formatMarks, formatPct, formatScore, modeLabel } from '../utils/format.ts'
import { Banner, EmptyState } from '../components/Status.tsx'
import { Button } from '../components/Button.tsx'

class ChartsErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="surface-card p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-[var(--ink)] m-0">
            Charts could not be loaded right now.
          </p>
          <p className="text-xs text-[var(--muted)] m-0">
            Your recorded scores and tables below remain accurate.
          </p>
          <Button size="sm" variant="secondary" onClick={() => this.setState({ hasError: false })}>
            Retry charts
          </Button>
        </div>
      )
    }
    return this.props.children
  }
}

function ChartsFallback() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading charts">
      <div className="min-h-[280px] surface-card p-5 sm:p-6 animate-pulse space-y-4">
        <div className="h-4 w-40 rounded bg-[var(--surface-alt)]" />
        <div className="h-[200px] w-full rounded-xl bg-[var(--surface-alt)]" />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="min-h-[260px] surface-card p-5 sm:p-6 animate-pulse space-y-4">
          <div className="h-4 w-44 rounded bg-[var(--surface-alt)]" />
          <div className="h-[180px] w-full rounded-xl bg-[var(--surface-alt)]" />
        </div>
      </div>
    </div>
  )
}

function shortRadarLabel(topicName: string): string {
  const map: Record<string, string> = {
    'Average and Problem on Ages, Numbers': 'Averages & Ages',
    'Boats & Streams, Races': 'Boats & Races',
    'Clocks & Calendar': 'Clocks',
    'Data Interpretation & Data Sufficiency': 'DI & DS',
    'Mixture and Alligation': 'Mixtures',
    'Permutation & Combination': 'P & C',
    'Pipes & Cisterns': 'Pipes',
    'Profit, Loss and Discount': 'Profit & Loss',
    'Ratio, Proportion and Partnership': 'Ratios',
    'Simple Interest and Compound Interest': 'SI & CI',
    'Speed, Distance and Time': 'Speed & Time',
    'Number Series / Alphabet Cyclic Series': 'Series',
    'Statement & Argument, Statement & Conclusion, Statement & Assumption': 'Statements',
    'Analogy, Classification': 'Analogy',
    'Seating Arrangement': 'Seating',
    'Direction Sense': 'Directions',
    'Order and Ranking': 'Ranking',
    'Coding Decoding': 'Coding',
    'Blood Relation': 'Relations',
    'Numerical Reasoning': 'Num. Logic',
  }
  return map[topicName] ?? topicName
}

const ChartsBundle = lazy(() =>
  import('../features/analytics/Charts.tsx').then(m => ({
    default: function Bundle({
      byDiff,
      radarItems,
      hasRadarData,
      trendPoints,
      quantAcc,
      reasonAcc,
      quantN,
      reasonN,
    }: {
      byDiff: Parameters<typeof m.DifficultyBarChart>[0]['byDiff']
      radarItems: { label: string; score: number }[]
      hasRadarData: boolean
      trendPoints: { day: string; shortDay: string; solved: number; accuracy: number }[]
      quantAcc: number
      reasonAcc: number
      quantN: number
      reasonN: number
    }) {
      const showSubjects = quantN > 0 && reasonN > 0
      return (
        <div className="space-y-5">
          {trendPoints.length >= 2 && (
            <div className="surface-card p-5 sm:p-6 space-y-2 min-h-[280px]">
              <h2 className="text-base font-bold text-[var(--ink)] m-0">Accuracy trend</h2>
              <p className="text-[13px] text-[var(--muted)] m-0">Selected window · daily percentage correct</p>
              <m.DailyTrendChart points={trendPoints} />
            </div>
          )}

          <div className={`grid grid-cols-1 ${showSubjects ? 'xl:grid-cols-2' : ''} gap-5`}>
            <div className="surface-card p-5 sm:p-6 space-y-2 min-h-[260px]">
              <h2 className="text-base font-bold text-[var(--ink)] m-0">Accuracy by difficulty</h2>
              <p className="text-[13px] text-[var(--muted)] m-0">Selected window</p>
              <m.DifficultyBarChart byDiff={byDiff} />
            </div>
            {showSubjects && (
              <div className="surface-card p-5 sm:p-6 space-y-2 min-h-[260px]">
                <h2 className="text-base font-bold text-[var(--ink)] m-0">Section comparison</h2>
                <p className="text-[13px] text-[var(--muted)] m-0 tabular-nums">
                  Quantitative ({quantN}) vs Reasoning ({reasonN}) · selected window
                </p>
                <m.SubjectComparisonChart
                  quantAcc={quantAcc}
                  reasonAcc={reasonAcc}
                  quantN={quantN}
                  reasonN={reasonN}
                />
              </div>
            )}
          </div>

          {hasRadarData && (
            <div className="surface-card p-5 sm:p-6 space-y-2 min-h-[300px]">
              <h2 className="text-base font-bold text-[var(--ink)] m-0">Topic mastery</h2>
              <p className="text-[13px] text-[var(--muted)] m-0">All time · independent of date filter</p>
              <m.MasteryRadarChart items={radarItems} />
            </div>
          )}
        </div>
      )
    },
  })),
)

function AchievementIcon({ name }: { name: Achievement['icon'] }) {
  switch (name) {
    case 'footprints': return <Footprints size={18} aria-hidden="true" />
    case 'flame': return <Flame size={18} aria-hidden="true" />
    case 'award': return <Award size={18} aria-hidden="true" />
    case 'trophy': return <Trophy size={18} aria-hidden="true" />
    case 'compass': return <Compass size={18} aria-hidden="true" />
    case 'rotate': return <RotateCcw size={18} aria-hidden="true" />
    case 'pen': return <PenTool size={18} aria-hidden="true" />
    default: return <Target size={18} aria-hidden="true" />
  }
}

export default function Analytics() {
  const { manifest, loading: catLoading, error: catError, retry } = useCatalog()
  const attempts = useLiveQuery(() => db.attempts.toArray(), [], [])
  const sessions = useLiveQuery(
    () => db.sessions.where('status').equals('submitted').reverse().sortBy('submittedAt'),
    [],
    [],
  )
  const notes = useLiveQuery(() => db.notes.toArray(), [], [])
  const mistakeTags = useLiveQuery(() => db.mistakeTags.toArray(), [], [])

  const [windowDays, setWindowDays] = useState<number | 'all'>(30)
  const [section, setSection] = useState<Section | 'all'>('all')
  const [mode, setMode] = useState<Mode | 'all'>('all')
  const [radarSection, setRadarSection] = useState<Section>('Quantitative Aptitude')
  const [historyQuery, setHistoryQuery] = useState('')
  const [historyMode, setHistoryMode] = useState<Mode | 'all'>('all')
  const [historyWindow, setHistoryWindow] = useState<number | 'all'>('all')

  const hasActiveFilters = windowDays !== 30 || section !== 'all' || mode !== 'all'
  const hasHistoryFilters = historyQuery.trim() !== '' || historyMode !== 'all' || historyWindow !== 'all'

  // Pre-group attempts by sessionId in O(A) instead of O(S * A)
  const attemptsBySession = useMemo(() => {
    const map = new Map<string, AttemptRecord[]>()
    for (const a of attempts) {
      const list = map.get(a.sessionId)
      if (list) list.push(a)
      else map.set(a.sessionId, [a])
    }
    return map
  }, [attempts])

  const filtered = useMemo(
    () => (manifest ? filterAttempts(attempts, manifest, { windowDays, section, topicKey: 'all', mode }) : []),
    [manifest, attempts, windowDays, section, mode],
  )
  const stats = useMemo(() => computeSummaryStats(filtered), [filtered])
  const heat = useMemo(() => (manifest ? computeSubtopicHeatmap(filtered, manifest) : []), [manifest, filtered])
  const allTime = useMemo(() => (manifest ? computeAllTimeProgress(attempts, manifest) : null), [manifest, attempts])
  const daily = useMemo(() => computeDailyActivity(attempts), [attempts])
  const achievements = useMemo(
    () => evaluateAchievements(manifest, sessions, attempts, notes),
    [manifest, sessions, attempts, notes],
  )

  const trendPoints = useMemo(() => {
    const byDay = new Map<string, { c: number; n: number }>()
    for (const a of filtered) {
      if (a.correct === null) continue
      const g = byDay.get(a.day) ?? { c: 0, n: 0 }
      g.n++
      if (a.correct) g.c++
      byDay.set(a.day, g)
    }
    return Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, v]) => ({
        day,
        shortDay: day.slice(5),
        solved: v.n,
        accuracy: Math.round((100 * v.c) / v.n),
      }))
  }, [filtered])

  const subjectSplit = useMemo(() => {
    const q = filtered.filter(a => a.correct !== null && a.ref.topicKey.startsWith('q-'))
    const r = filtered.filter(a => a.correct !== null && a.ref.topicKey.startsWith('r-'))
    const qC = q.filter(a => a.correct).length
    const rC = r.filter(a => a.correct).length
    return {
      quantN: q.length,
      reasonN: r.length,
      quantAcc: q.length ? Math.round((100 * qC) / q.length) : 0,
      reasonAcc: r.length ? Math.round((100 * rC) / r.length) : 0,
    }
  }, [filtered])

  // Actionable insights with real destination links
  const insights = useMemo(() => {
    const list: { text: string; cta: string; to: string }[] = []
    if (subjectSplit.quantN >= 10 && subjectSplit.reasonN >= 10) {
      const diff = subjectSplit.quantAcc - subjectSplit.reasonAcc
      if (Math.abs(diff) >= 8) {
        const stronger = diff > 0 ? 'Quantitative Aptitude' : 'Reasoning Aptitude'
        const weaker = diff > 0 ? 'Reasoning Aptitude' : 'Quantitative Aptitude'
        const weakerQuery = weaker === 'Reasoning Aptitude' ? 'reasoning' : 'quant'
        list.push({
          text: `In this window, ${stronger} accuracy is ${Math.abs(diff)} percentage points higher than ${weaker}.`,
          cta: `Practice ${weaker === 'Reasoning Aptitude' ? 'Reasoning' : 'Quantitative'}`,
          to: `/topics?section=${weakerQuery}`,
        })
      }
    }
    if (stats.avgActiveSec !== null && stats.avgTargetSec !== null && stats.answered >= 10) {
      const gap = stats.avgActiveSec - stats.avgTargetSec
      if (gap > 8) {
        list.push({
          text: `Your average pace is ${stats.avgActiveSec.toFixed(0)} s per question vs a ${stats.avgTargetSec.toFixed(0)} s target.`,
          cta: 'Try speed drill',
          to: '/builder?preset=speed-drill',
        })
      }
    }
    if (mistakeTags.length >= 2) {
      const counts = new Map<string, number>()
      for (const t of mistakeTags) counts.set(t.category, (counts.get(t.category) ?? 0) + 1)
      const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]
      if (top) {
        const cat = top[0] as keyof typeof MISTAKE_META
        list.push({
          text: `Most tagged errors (all time) are "${MISTAKE_META[cat]?.label ?? top[0]}" (${top[1]} items).`,
          cta: 'Drill these mistakes',
          to: `/revision?tab=notebook&cat=${cat}`,
        })
      }
    }
    if (allTime && allTime.weakTopics.length > 0) {
      const w = allTime.weakTopics[0]!
      list.push({
        text: `Lowest mastery topic (all time) is ${w.topicName} at ${Math.round(w.mastery)}% across ${w.n} solved.`,
        cta: 'Practice topic',
        to: `/topics/${w.topicKey}`,
      })
    }
    return list
  }, [subjectSplit, stats, mistakeTags, allTime])

  const radarItems = useMemo(() => {
    if (!manifest || !allTime) return []
    return manifest.topics
      .filter(t => t.section === radarSection)
      .map(t => {
        const tp = allTime.byTopic.get(t.key)
        const solved = tp ? tp.byDifficulty.easy.n + tp.byDifficulty.medium.n + tp.byDifficulty.hard.n : 0
        return {
          label: shortRadarLabel(t.topic),
          score: Number((tp?.mastery ?? 0).toFixed(1)),
          solved,
        }
      })
      .sort((a, b) => b.score - a.score || b.solved - a.solved)
      .slice(0, 8)
      .map(({ label, score }) => ({ label, score }))
  }, [manifest, allTime, radarSection])
  const hasRadarData = radarItems.some(item => item.score > 0)

  const weaknessItems = useMemo(() => {
    if (!manifest) return []
    const items: { title: string; kind: 'accuracy' | 'speed' | 'repeat' | 'difficulty'; detail: string; to: string; cta: string }[] = []
    const topicNames = new Map(manifest.topics.map(t => [t.key, t.topic]))

    const byTopic = new Map<string, { c: number; n: number; activeMs: number; targetMs: number }>()
    const repeatedWrong = new Map<string, { topicKey: string; count: number }>()
    for (const a of filtered) {
      if (a.correct === null) continue
      const g = byTopic.get(a.ref.topicKey) ?? { c: 0, n: 0, activeMs: 0, targetMs: 0 }
      g.n++
      if (a.correct) g.c++
      else {
        const r = repeatedWrong.get(a.ref.id) ?? { topicKey: a.ref.topicKey, count: 0 }
        r.count++
        repeatedWrong.set(a.ref.id, r)
      }
      g.activeMs += a.activeMs
      g.targetMs += a.targetMs
      byTopic.set(a.ref.topicKey, g)
    }

    const lowAcc = Array.from(byTopic.entries())
      .filter(([, v]) => v.n >= 3 && (100 * v.c) / v.n < 60)
      .sort((a, b) => a[1].c / a[1].n - b[1].c / b[1].n)[0]
    if (lowAcc) {
      items.push({
        title: `Low accuracy · ${topicNames.get(lowAcc[0]) ?? lowAcc[0]}`,
        kind: 'accuracy',
        detail: `${Math.round((100 * lowAcc[1].c) / lowAcc[1].n)}% right across ${lowAcc[1].n} graded answers in this window.`,
        to: `/topics/${lowAcc[0]}`,
        cta: 'Practice topic',
      })
    }

    const slowTopic = Array.from(byTopic.entries())
      .filter(([, v]) => v.n >= 3 && v.activeMs > v.targetMs * 1.2)
      .sort((a, b) => b[1].activeMs / b[1].targetMs - a[1].activeMs / a[1].targetMs)[0]
    if (slowTopic) {
      const avgS = Math.round(slowTopic[1].activeMs / slowTopic[1].n / 1000)
      const tgtS = Math.round(slowTopic[1].targetMs / slowTopic[1].n / 1000)
      items.push({
        title: `Slow solving · ${topicNames.get(slowTopic[0]) ?? slowTopic[0]}`,
        kind: 'speed',
        detail: `Average ${avgS} s per question vs ${tgtS} s target (${slowTopic[1].n} answers).`,
        to: `/topics/${slowTopic[0]}`,
        cta: 'Build speed',
      })
    }

    const repeatCount = Array.from(repeatedWrong.values()).filter(r => r.count >= 2).length
    if (repeatCount > 0) {
      items.push({
        title: `Repeated mistakes · ${repeatCount} ${repeatCount === 1 ? 'question' : 'questions'}`,
        kind: 'repeat',
        detail: 'Answered incorrectly more than once in this window — focus on the step-by-step concept.',
        to: '/revision?tab=notebook',
        cta: 'Open Mistake Notebook',
      })
    }

    const hardData = stats.byDiff.hard
    const easyData = stats.byDiff.easy
    const hardN = hardData.c + hardData.w
    const easyN = easyData.c + easyData.w
    if (hardN >= 3 && easyN >= 3) {
      const hAcc = (100 * hardData.c) / hardN
      const eAcc = (100 * easyData.c) / easyN
      if (eAcc - hAcc >= 20) {
        items.push({
          title: 'Difficulty gap · Hard questions',
          kind: 'difficulty',
          detail: `Easy accuracy is ${Math.round(eAcc)}% vs Hard at ${Math.round(hAcc)}% (${hardN} hard answers).`,
          to: '/topics?level=hard',
          cta: 'Browse Hard topics',
        })
      }
    }
    return items
  }, [manifest, filtered, stats.byDiff])

  // Genuine Personal Bests (require >= 10 graded answers so tiny custom tests don't dominate bestMock)
  const personalBests = useMemo(() => {
    const mocks = sessions.filter(s => s.mode === 'mock' || s.mode === 'custom')
    let bestMock: { label: string; acc: number; total: number } | null = null
    for (const s of mocks) {
      const sAtt = (attemptsBySession.get(s.id) ?? []).filter(a => a.correct !== null)
      if (sAtt.length < 10) continue
      const acc = Math.round((100 * sAtt.filter(a => a.correct).length) / sAtt.length)
      if (!bestMock || acc > bestMock.acc || (acc === bestMock.acc && sAtt.length > bestMock.total)) {
        bestMock = { label: s.label, acc, total: sAtt.length }
      }
    }

    const activeDaysSorted = Array.from(daily.countsByDay.entries())
      .filter(([, c]) => c > 0)
      .map(([d]) => d)
      .sort()
    let longestStreak = 0
    let run = 0
    let prevDay = ''
    for (const d of activeDaysSorted) {
      if (prevDay && addDaysLocal(prevDay, 1) === d) run++
      else run = 1
      if (run > longestStreak) longestStreak = run
      prevDay = d
    }

    let bestDay: { day: string; count: number } | null = null
    for (const [day, count] of daily.countsByDay.entries()) {
      if (count > 0 && (!bestDay || count > bestDay.count)) bestDay = { day, count }
    }

    const activeSet = new Set(activeDaysSorted)
    const currentStreak = computeStreak(activeSet, localDay())

    return { bestMock, longestStreak, currentStreak, bestDay }
  }, [sessions, attemptsBySession, daily.countsByDay])

  // Filterable session history (explicitly exclude null submittedAt when date window is active)
  const filteredSessions = useMemo(() => {
    const q = historyQuery.trim().toLowerCase()
    const minDay = historyWindow === 'all' ? null : addDaysLocal(localDay(), -(historyWindow - 1))
    return sessions.filter(s => {
      if (historyMode !== 'all' && s.mode !== historyMode) return false
      if (minDay !== null && (!s.submittedAt || localDay(s.submittedAt) < minDay)) return false
      if (q && !s.label.toLowerCase().includes(q) && !modeLabel(s.mode).toLowerCase().includes(q)) return false
      return true
    })
  }, [sessions, historyQuery, historyMode, historyWindow])

  const totalCatalog = manifest?.total ?? 0
  const coveragePct = totalCatalog > 0 ? Math.round((100 * (allTime?.totalDistinct ?? 0)) / totalCatalog) : 0

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--ink)] tracking-tight m-0">
            Analytics
          </h1>
          <p className="text-[14px] text-[var(--muted)] mt-1 m-0">
            Real scores and pace calculated strictly from your recorded sessions.
          </p>
        </div>
        <Link
          to="/analytics/report"
          className="btn-touch brand-button inline-flex items-center gap-2 px-4 rounded-xl text-sm font-semibold no-underline"
        >
          <Printer size={15} aria-hidden="true" /> Print / Export CSV
        </Link>
      </div>

      {catError && !manifest && (
        <Banner tone="danger" title="Catalog unavailable" action={<Button size="sm" onClick={retry}>Retry</Button>}>
          {catError}
        </Banner>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 text-[13px]">
        <select
          aria-label="Time window"
          value={String(windowDays)}
          onChange={e => setWindowDays(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)]"
        >
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
          <option value="all">All time</option>
        </select>

        <select
          aria-label="Section filter"
          value={section}
          onChange={e => setSection(e.target.value as Section | 'all')}
          className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)]"
        >
          <option value="all">All sections</option>
          <option value="Quantitative Aptitude">Quantitative</option>
          <option value="Reasoning Aptitude">Reasoning</option>
        </select>

        <select
          aria-label="Mode filter"
          value={mode}
          onChange={e => setMode(e.target.value as Mode | 'all')}
          className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)]"
        >
          <option value="all">All modes</option>
          <option value="practice">Practice</option>
          <option value="revision">Revision</option>
          <option value="mock">Mock Tests</option>
          <option value="custom">Custom Tests</option>
        </select>

        <select
          aria-label="Radar section"
          value={radarSection}
          onChange={e => setRadarSection(e.target.value as Section)}
          className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)]"
        >
          <option value="Quantitative Aptitude">Mastery chart: Quant</option>
          <option value="Reasoning Aptitude">Mastery chart: Reasoning</option>
        </select>

        {hasActiveFilters && (
          <Button
            size="sm"
            variant="ghost"
            className="min-h-[44px] justify-center sm:justify-start"
            onClick={() => {
              setWindowDays(30)
              setSection('all')
              setMode('all')
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {/* Distinct KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="surface-card p-5 space-y-1">
          <div className="text-[13px] font-semibold text-[var(--muted)]">Accuracy</div>
          <div className="text-2xl font-bold text-[var(--ink)]">
            {manifest ? (stats.accuracy !== null ? `${stats.accuracy.toFixed(1)}%` : '—') : '—'}
          </div>
          <div className="text-[13px] text-[var(--muted)]">
            {manifest ? `${stats.correct}/${stats.answered} answered · window` : 'Loading…'}
          </div>
        </div>

        <div className="surface-card p-5 space-y-1">
          <div className="text-[13px] font-semibold text-[var(--muted)]">Avg time</div>
          <div className="text-2xl font-bold text-[var(--ink)]">
            {manifest ? (stats.avgActiveSec !== null ? `${stats.avgActiveSec.toFixed(0)} s` : '—') : '—'}
          </div>
          <div className="text-[13px] text-[var(--muted)]">
            {manifest ? `target ${stats.avgTargetSec !== null ? `${stats.avgTargetSec.toFixed(0)} s` : '—'} · window` : 'Loading…'}
          </div>
        </div>

        <div className="surface-card p-5 space-y-1">
          <div className="text-[13px] font-semibold text-[var(--muted)]">Coverage · All time</div>
          <div className="text-2xl font-bold text-[var(--ink)]">
            {manifest && allTime ? (
              <>
                {allTime.totalDistinct.toLocaleString()}
                {totalCatalog > 0 && <span className="text-sm font-normal text-[var(--muted)]"> / {totalCatalog.toLocaleString()}</span>}
              </>
            ) : (
              '—'
            )}
          </div>
          <div className="text-[13px] text-[var(--muted)]">
            {manifest && allTime ? `${coveragePct}% unique questions answered` : 'Loading catalog…'}
          </div>
        </div>

        <div className="surface-card p-5 space-y-1">
          <div className="text-[13px] font-semibold text-[var(--muted)]">Readiness · All time</div>
          <div className="text-2xl font-bold text-[var(--ink)]">
            {manifest && allTime ? (
              <>
                {formatScore(allTime.readinessScore, 1)}<span className="text-sm font-normal text-[var(--muted)]">/100</span>
              </>
            ) : (
              '—'
            )}
          </div>
          <div className="text-[13px] text-[var(--muted)]">Independent of date filter</div>
        </div>
      </div>

      {/* Actionable Insights with Direct Links */}
      {insights.length > 0 && (
        <section className="border-t border-b border-[var(--line)] divide-y divide-[var(--line)]">
          {insights.map((ins, i) => (
            <div key={i} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[14px] text-[var(--ink)] m-0">{ins.text}</p>
              <Link
                to={ins.to}
                className="inline-flex items-center gap-1 min-h-[44px] text-[13px] font-semibold text-[var(--action)] hover:underline no-underline shrink-0"
              >
                <span>{ins.cta}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          ))}
        </section>
      )}

      {/* Charts with ErrorBoundary + Height-matched skeleton */}
      {catLoading && !manifest ? (
        <ChartsFallback />
      ) : stats.answered === 0 ? (
        <EmptyState
          title="No graded answers in this window"
          description="Try widening the date filter or complete a practice session to see trends."
          action={
            <Link to="/topics" className="btn-touch inline-flex items-center px-4 rounded-xl bg-[var(--action)] text-[var(--on-action)] text-sm font-semibold no-underline">
              Start practicing
            </Link>
          }
        />
      ) : (
        <ChartsErrorBoundary>
          <Suspense fallback={<ChartsFallback />}>
            <ChartsBundle
              byDiff={stats.byDiff}
              radarItems={radarItems}
              hasRadarData={hasRadarData}
              trendPoints={trendPoints}
              quantAcc={subjectSplit.quantAcc}
              reasonAcc={subjectSplit.reasonAcc}
              quantN={subjectSplit.quantN}
              reasonN={subjectSplit.reasonN}
            />
          </Suspense>
        </ChartsErrorBoundary>
      )}

      {/* Pace (Window) & Mistake Breakdown (All Time) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="surface-card p-5 space-y-3">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)] m-0">Speed vs accuracy</h2>
            <p className="text-[13px] text-[var(--muted)] m-0">Selected window</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[14px] tabular-nums">
            <div className="p-3.5 rounded-xl bg-[var(--success-bg)] border border-[var(--success)]/30">
              <div className="text-[13px] text-[var(--success)] font-semibold">Fast &amp; Right</div>
              <div className="text-xl font-bold mt-1">{stats.flags['Fast & Right']}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--action-soft)] border border-[var(--action)]/30">
              <div className="text-[13px] text-[var(--action)] font-semibold">Slow &amp; Right</div>
              <div className="text-xl font-bold mt-1">{stats.flags['Slow & Right']}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning)]/30">
              <div className="text-[13px] text-[var(--warning)] font-semibold">Fast &amp; Wrong</div>
              <div className="text-xl font-bold mt-1">{stats.flags['Fast & Wrong/Guess']}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger)]/30">
              <div className="text-[13px] text-[var(--danger)] font-semibold">Slow &amp; Wrong</div>
              <div className="text-xl font-bold mt-1">{stats.flags['Slow & Wrong']}</div>
            </div>
          </div>
        </div>

        <div className="surface-card p-5 space-y-3">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)] m-0">Mistake breakdown</h2>
            <p className="text-[13px] text-[var(--muted)] m-0">All time · independent of date filter</p>
          </div>
          {mistakeTags.length === 0 ? (
            <p className="text-[14px] text-[var(--muted)] m-0">
              Tag incorrect answers in Practice, Review, or the Mistake Notebook to track error patterns.
            </p>
          ) : (
            <div className="space-y-2.5 text-[14px] tabular-nums">
              {MISTAKE_CATEGORIES.map(c => {
                const count = mistakeTags.filter(t => t.category === c).length
                const pct = (100 * count) / mistakeTags.length
                return (
                  <Link
                    key={c}
                    to={`/revision?tab=notebook&cat=${c}`}
                    className="block py-1 min-h-[44px] space-y-1 no-underline hover:opacity-85"
                  >
                    <div className="flex justify-between text-[13px]">
                      <span className="font-semibold text-[var(--ink)]">{MISTAKE_META[c].label}</span>
                      <span className="text-[var(--muted)]">{count}</span>
                    </div>
                    <div className="progress-track !h-[5px]">
                      <div className="progress-fill" style={{ width: `${pct}%`, backgroundColor: MISTAKE_META[c].colorVar }} />
                    </div>
                  </Link>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Intelligent Weakness Analysis */}
      {weaknessItems.length > 0 && (
        <section className="surface-card p-5 sm:p-6 space-y-3">
          <div className="flex items-center gap-2">
            <AlertCircle size={18} className="text-[var(--warning)] shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-[var(--ink)] m-0">Where am I losing time &amp; accuracy?</h2>
              <p className="text-[13px] text-[var(--muted)] m-0">Selected window · requires 3+ answers per category</p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {weaknessItems.map((item, idx) => (
              <div key={idx} className="p-3.5 rounded-xl bg-[var(--surface-alt)] border border-[var(--line)] flex flex-col justify-between gap-2">
                <div className="space-y-1">
                  <div className="text-[14px] font-bold text-[var(--ink)]">{item.title}</div>
                  <p className="text-[13px] text-[var(--muted)] m-0">{item.detail}</p>
                </div>
                <Link to={item.to} className="inline-flex items-center gap-1 min-h-[44px] text-[13px] font-semibold text-[var(--action)] hover:underline no-underline w-fit">
                  <span>{item.cta}</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Personal Bests */}
      {(personalBests.bestMock || personalBests.longestStreak > 0 || personalBests.bestDay) && (
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)] m-0">Personal bests</h2>
            <p className="text-[13px] text-[var(--muted)] m-0">All time · calculated strictly from recorded sessions</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
            <div className="surface-card p-4 space-y-1">
              <div className="text-[12px] font-semibold text-[var(--muted)]">Best test accuracy (10+ Q)</div>
              {personalBests.bestMock ? (
                <>
                  <div className="text-xl font-bold text-[var(--ink)]">{personalBests.bestMock.acc}%</div>
                  <div className="text-[12px] text-[var(--muted)] truncate" title={personalBests.bestMock.label}>
                    {personalBests.bestMock.label} ({personalBests.bestMock.total} Q)
                  </div>
                </>
              ) : (
                <div className="text-sm text-[var(--muted)]">Complete a 10+ Q mock or custom test</div>
              )}
            </div>
            <div className="surface-card p-4 space-y-1">
              <div className="text-[12px] font-semibold text-[var(--muted)]">Longest streak</div>
              <div className="text-xl font-bold text-[var(--ink)]">{personalBests.longestStreak} {personalBests.longestStreak === 1 ? 'day' : 'days'}</div>
              <div className="text-[12px] text-[var(--muted)]">Current: {personalBests.currentStreak} {personalBests.currentStreak === 1 ? 'day' : 'days'}</div>
            </div>
            <div className="surface-card p-4 space-y-1">
              <div className="text-[12px] font-semibold text-[var(--muted)]">Most productive day</div>
              {personalBests.bestDay ? (
                <>
                  <div className="text-xl font-bold text-[var(--ink)]">
                    {personalBests.bestDay.count} {personalBests.bestDay.count === 1 ? 'question' : 'questions'}
                  </div>
                  <div className="text-[12px] text-[var(--muted)]">{personalBests.bestDay.day}</div>
                </>
              ) : (
                <div className="text-sm text-[var(--muted)]">—</div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Activity Heatmap (All time 12 weeks) */}
      <ActivityHeatmap countsByDay={daily.countsByDay} />

      {/* Achievements (All time) */}
      <section id="achievements" className="surface-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)] m-0">Achievements</h2>
            <p className="text-[13px] text-[var(--muted)] m-0">All time · earned from real study milestones</p>
          </div>
          <span className="text-[13px] font-bold text-[var(--action)] tabular-nums">
            {achievements.filter(a => a.unlocked).length} / {achievements.length} unlocked
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {achievements.map(a => (
            <div
              key={a.id}
              className={`p-4 rounded-xl border flex items-start gap-3 ${
                a.unlocked
                  ? 'bg-[var(--action-soft)]/50 border-[var(--action)]/40'
                  : 'bg-[var(--surface)] border-[var(--line)]'
              }`}
            >
              <span
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  a.unlocked ? 'bg-[var(--action)] text-[var(--on-action)]' : 'bg-[var(--surface)] text-[var(--muted)] border border-[var(--line)]'
                }`}
              >
                <AchievementIcon name={a.icon} />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-[14px] font-bold text-[var(--ink)]">{a.title}</div>
                <p className="text-[13px] text-[var(--muted)] m-0 leading-snug">{a.description}</p>
                <div className="text-[12px] font-semibold tabular-nums text-[var(--muted)]">
                  {a.unlocked ? 'Unlocked' : `${a.progress} / ${a.target}`}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Formula Explainer */}
      <details className="surface-card p-5 text-[14px]">
        <summary className="cursor-pointer font-semibold text-[var(--ink)] flex items-center gap-2 min-h-[44px]">
          <Info size={16} className="text-[var(--action)] shrink-0" aria-hidden="true" />
          <span>How mastery &amp; readiness are calculated</span>
        </summary>
        <div className="pt-3 space-y-2 text-[13px] text-[var(--muted)] leading-relaxed">
          <p className="m-0">
            <strong>Band score:</strong> <code>(80 × correct + 20 × fast_correct) / max(20, answered)</code> — correctness counts for 80% and solving within target time counts for 20%. Using a minimum denominator of 20 prevents inflating mastery from a single lucky answer.
          </p>
          <p className="m-0">
            <strong>Topic mastery:</strong> <code>0.25 × Easy + 0.35 × Medium + 0.40 × Hard</code>. A topic is marked <em>Mastered</em> when mastery ≥ 80 with at least 20 unique questions answered at every difficulty level.
          </p>
          <p className="m-0">
            <strong>Readiness index:</strong> Equal 50/50 average across all Quantitative and Reasoning topics (unstarted topics score 0). It is a study index out of 100 — not a predicted pass probability.
          </p>
        </div>
      </details>

      {/* Subtopic Performance Table */}
      {heat.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--ink)] m-0">Subtopic performance</h2>
            <span className="text-[13px] text-[var(--muted)] tabular-nums">
              {heat.length > 50 ? `Showing 50 of ${heat.length} subtopics` : `${heat.length} ${heat.length === 1 ? 'subtopic' : 'subtopics'}`}
            </span>
          </div>
          <div className="overflow-x-auto border-t border-b border-[var(--line)] max-h-96 overflow-y-auto">
            <table className="w-full text-[14px] border-collapse tabular-nums">
              <thead className="sticky top-0 bg-[var(--surface)] z-10">
                <tr className="border-b border-[var(--line)] text-[13px] text-[var(--muted)]">
                  <th scope="col" className="text-left py-2.5 pr-3 font-semibold">Topic</th>
                  <th scope="col" className="text-left py-2.5 px-2 font-semibold">Subtopic</th>
                  <th scope="col" className="text-left py-2.5 px-2 font-semibold">Level</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Right / Total</th>
                  <th scope="col" className="text-right py-2.5 pl-2 font-semibold">Accuracy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {heat.slice(0, 50).map((cell, i) => (
                  <tr key={i}>
                    <td className="py-2.5 pr-3 font-medium">{cell.topicName}</td>
                    <td className="py-2.5 px-2">
                      <Link
                        to={`/topics/${cell.topicKey}?level=${cell.difficulty}&subtopic=${encodeURIComponent(cell.subtopic)}`}
                        aria-label={`Practice ${cell.subtopic} (${cell.difficulty}) in ${cell.topicName}`}
                        className="inline-flex items-center min-h-[36px] text-[var(--action)] hover:underline no-underline"
                      >
                        {cell.subtopic}
                      </Link>
                    </td>
                    <td className="py-2.5 px-2 capitalize">{cell.difficulty}</td>
                    <td className="py-2.5 px-2 text-right">{cell.c}/{cell.n}</td>
                    <td className="py-2.5 pl-2 text-right font-semibold whitespace-nowrap">
                      {formatPct(cell.c, cell.n)}
                      {cell.n < 5 && <span className="ml-1 text-[12px] font-normal text-[var(--muted)]">(low sample)</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Filterable Personal Study History */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--ink)] m-0">Completed sessions</h2>
          <span className="text-[13px] text-[var(--muted)] tabular-nums">
            {filteredSessions.length} of {sessions.length}
          </span>
        </div>

        {sessions.length > 0 && (
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 text-[13px]">
            <div className="relative flex-1 min-w-0 sm:min-w-[200px]">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                aria-label="Search sessions"
                placeholder="Search session history…"
                value={historyQuery}
                onChange={e => setHistoryQuery(e.target.value)}
                className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
              />
            </div>
            <select
              aria-label="History mode filter"
              value={historyMode}
              onChange={e => setHistoryMode(e.target.value as Mode | 'all')}
              className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)]"
            >
              <option value="all">All types</option>
              <option value="practice">Practice</option>
              <option value="revision">Revision</option>
              <option value="mock">Mock Tests</option>
              <option value="custom">Custom Tests</option>
            </select>
            <select
              aria-label="History date filter"
              value={String(historyWindow)}
              onChange={e => setHistoryWindow(e.target.value === 'all' ? 'all' : Number(e.target.value))}
              className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)]"
            >
              <option value="all">All dates</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </select>
            {hasHistoryFilters && (
              <Button
                size="sm"
                variant="ghost"
                className="min-h-[44px] justify-center sm:justify-start"
                onClick={() => {
                  setHistoryQuery('')
                  setHistoryMode('all')
                  setHistoryWindow('all')
                }}
              >
                Clear filters
              </Button>
            )}
          </div>
        )}

        {sessions.length === 0 ? (
          <p className="text-[14px] text-[var(--muted)] m-0">No completed sessions yet.</p>
        ) : filteredSessions.length === 0 ? (
          <p className="text-[14px] text-[var(--muted)] m-0">No sessions match your current filters.</p>
        ) : (
          <div className="overflow-x-auto border-t border-b border-[var(--line)]">
            <table className="w-full text-[14px] border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[var(--line)] text-[13px] text-[var(--muted)]">
                  <th scope="col" className="text-left py-2.5 pr-3 font-semibold">Session</th>
                  <th scope="col" className="text-left py-2.5 px-2 font-semibold">Mode</th>
                  <th scope="col" className="text-left py-2.5 px-2 font-semibold">Submitted</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Accuracy</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Time</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Marks</th>
                  <th scope="col" className="text-right py-2.5 pl-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredSessions.map(s => {
                  const sAttempts = attemptsBySession.get(s.id) ?? []
                  const marksH = sAttempts.reduce((sum, a) => sum + a.marksHundredths, 0)
                  const graded = sAttempts.filter(a => a.correct !== null)
                  const right = graded.filter(a => a.correct).length
                  const totalMs = sAttempts.reduce((sum, a) => sum + a.activeMs, 0)
                  return (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-3 font-medium">{s.label}</td>
                      <td className="py-2.5 px-2">{modeLabel(s.mode)}</td>
                      <td className="py-2.5 px-2 text-[var(--muted)] whitespace-nowrap">
                        {s.submittedAt ? formatDateTime(s.submittedAt) : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right">{formatPct(right, graded.length)}</td>
                      <td className="py-2.5 px-2 text-right text-[var(--muted)] whitespace-nowrap">{formatElapsed(totalMs)}</td>
                      <td className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">
                        {formatMarks(marksH)} / {s.items.length}
                      </td>
                      <td className="py-2.5 pl-2 text-right whitespace-nowrap space-x-3">
                        <Link
                          to={`/results/${s.id}`}
                          aria-label={`View results for ${s.label}`}
                          className="inline-flex items-center min-h-[44px] text-[var(--action)] font-semibold hover:underline no-underline"
                        >
                          Results
                        </Link>
                        {(s.mode === 'mock' || s.mode === 'custom' || s.pools.length > 0) && (
                          <Link
                            to={`/builder?from=${s.id}`}
                            aria-label={`Repeat ${s.label}`}
                            className="inline-flex items-center min-h-[44px] text-[var(--muted)] font-medium hover:text-[var(--ink)] hover:underline no-underline"
                          >
                            Repeat
                          </Link>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
