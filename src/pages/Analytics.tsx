import { lazy, Suspense, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight,
  Award,
  Compass,
  Flame,
  Footprints,
  Info,
  PenTool,
  Printer,
  RotateCcw,
  Target,
  Trophy,
} from 'lucide-react'
import type { Mode, Section } from '../domain/models.ts'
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
import { formatDateTime } from '../utils/dates.ts'
import { formatMarks, formatPct, formatScore, modeLabel } from '../utils/format.ts'
import { EmptyState, SkeletonCard } from '../components/Status.tsx'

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
            <div className="surface-card p-5 sm:p-6 space-y-2">
              <h2 className="text-base font-bold text-[var(--ink)] m-0">Accuracy trend</h2>
              <p className="text-[13px] text-[var(--muted)] m-0">Selected window · daily percentage correct</p>
              <m.DailyTrendChart points={trendPoints} />
            </div>
          )}

          <div className={`grid grid-cols-1 ${showSubjects ? 'xl:grid-cols-2' : ''} gap-5`}>
            <div className="surface-card p-5 sm:p-6 space-y-2">
              <h2 className="text-base font-bold text-[var(--ink)] m-0">Accuracy by difficulty</h2>
              <p className="text-[13px] text-[var(--muted)] m-0">Selected window</p>
              <m.DifficultyBarChart byDiff={byDiff} />
            </div>
            {showSubjects && (
              <div className="surface-card p-5 sm:p-6 space-y-2">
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
            <div className="surface-card p-5 sm:p-6 space-y-2">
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
  const { manifest } = useCatalog()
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
      .map(t => ({
        label: shortRadarLabel(t.topic),
        score: Number((allTime.byTopic.get(t.key)?.mastery ?? 0).toFixed(1)),
      }))
      .slice(0, 8)
  }, [manifest, allTime, radarSection])
  const hasRadarData = radarItems.some(item => item.score > 0)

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

      {/* Filters */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 text-[13px]">
        <select
          aria-label="Time window"
          value={String(windowDays)}
          onChange={e => setWindowDays(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          className="min-h-[40px] rounded-xl border border-[var(--line)] bg-[var(--surface)]"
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
          className="min-h-[40px] rounded-xl border border-[var(--line)] bg-[var(--surface)]"
        >
          <option value="all">All sections</option>
          <option value="Quantitative Aptitude">Quantitative</option>
          <option value="Reasoning Aptitude">Reasoning</option>
        </select>

        <select
          aria-label="Mode filter"
          value={mode}
          onChange={e => setMode(e.target.value as Mode | 'all')}
          className="min-h-[40px] rounded-xl border border-[var(--line)] bg-[var(--surface)]"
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
          className="min-h-[40px] rounded-xl border border-[var(--line)] bg-[var(--surface)]"
        >
          <option value="Quantitative Aptitude">Mastery chart: Quant</option>
          <option value="Reasoning Aptitude">Mastery chart: Reasoning</option>
        </select>
      </div>

      {/* Distinct KPIs: Accuracy (window), Avg Time (window), Coverage (all time), Readiness (all time) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="surface-card p-5 space-y-1">
          <div className="text-[13px] font-semibold text-[var(--muted)]">Accuracy</div>
          <div className="text-2xl font-bold text-[var(--ink)]">
            {stats.accuracy !== null ? `${stats.accuracy.toFixed(1)}%` : '—'}
          </div>
          <div className="text-[13px] text-[var(--muted)]">
            {stats.correct}/{stats.answered} answered · window
          </div>
        </div>

        <div className="surface-card p-5 space-y-1">
          <div className="text-[13px] font-semibold text-[var(--muted)]">Avg time</div>
          <div className="text-2xl font-bold text-[var(--ink)]">
            {stats.avgActiveSec !== null ? `${stats.avgActiveSec.toFixed(0)} s` : '—'}
          </div>
          <div className="text-[13px] text-[var(--muted)]">
            target {stats.avgTargetSec !== null ? `${stats.avgTargetSec.toFixed(0)} s` : '—'} · window
          </div>
        </div>

        <div className="surface-card p-5 space-y-1">
          <div className="text-[13px] font-semibold text-[var(--muted)]">Coverage · All time</div>
          <div className="text-2xl font-bold text-[var(--ink)]">
            {(allTime?.totalDistinct ?? 0).toLocaleString()}
            {totalCatalog > 0 && <span className="text-sm font-normal text-[var(--muted)]"> / {totalCatalog.toLocaleString()}</span>}
          </div>
          <div className="text-[13px] text-[var(--muted)]">
            {coveragePct}% unique questions answered
          </div>
        </div>

        <div className="surface-card p-5 space-y-1">
          <div className="text-[13px] font-semibold text-[var(--muted)]">Readiness · All time</div>
          <div className="text-2xl font-bold text-[var(--ink)]">
            {formatScore(allTime?.readinessScore ?? 0, 1)}<span className="text-sm font-normal text-[var(--muted)]">/100</span>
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
                className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--action)] hover:underline no-underline shrink-0"
              >
                <span>{ins.cta}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          ))}
        </section>
      )}

      {/* Charts (only rendered when data exists) */}
      {stats.answered === 0 ? (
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
        <Suspense fallback={<SkeletonCard lines={5} />}>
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
      )}

      {/* Pace (Window) & Mistake Breakdown (All Time) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="surface-card p-5 space-y-3">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)] m-0">Speed vs accuracy</h2>
            <p className="text-[13px] text-[var(--muted)] m-0">Selected window</p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-[14px] tabular-nums">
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
                    className="block space-y-1 no-underline hover:opacity-85"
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
                  : 'bg-[var(--surface-alt)]/45 border-[var(--line)] opacity-80'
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
        <summary className="cursor-pointer font-semibold text-[var(--ink)] flex items-center gap-2">
          <Info size={16} className="text-[var(--action)]" aria-hidden="true" />
          How mastery &amp; readiness are calculated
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
          <h2 className="text-base font-bold text-[var(--ink)] m-0">Subtopic performance</h2>
          <div className="overflow-x-auto border-t border-b border-[var(--line)] max-h-96 overflow-y-auto">
            <table className="w-full text-[14px] border-collapse tabular-nums">
              <thead>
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
                        className="text-[var(--action)] hover:underline no-underline"
                      >
                        {cell.subtopic}
                      </Link>
                    </td>
                    <td className="py-2.5 px-2 capitalize">{cell.difficulty}</td>
                    <td className="py-2.5 px-2 text-right">{cell.c}/{cell.n}</td>
                    <td className="py-2.5 pl-2 text-right font-semibold">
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

      {/* Session History */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-[var(--ink)] m-0">Completed sessions</h2>
        {sessions.length === 0 ? (
          <p className="text-[14px] text-[var(--muted)] m-0">No completed sessions yet.</p>
        ) : (
          <div className="overflow-x-auto border-t border-b border-[var(--line)]">
            <table className="w-full text-[14px] border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[var(--line)] text-[13px] text-[var(--muted)]">
                  <th scope="col" className="text-left py-2.5 pr-3 font-semibold">Session</th>
                  <th scope="col" className="text-left py-2.5 px-2 font-semibold">Mode</th>
                  <th scope="col" className="text-left py-2.5 px-2 font-semibold">Submitted</th>
                  <th scope="col" className="text-right py-2.5 px-2 font-semibold">Marks</th>
                  <th scope="col" className="text-right py-2.5 pl-2 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {sessions.map(s => {
                  const sAttempts = attempts.filter(a => a.sessionId === s.id)
                  const marksH = sAttempts.reduce((sum, a) => sum + a.marksHundredths, 0)
                  return (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-3 font-medium">{s.label}</td>
                      <td className="py-2.5 px-2">{modeLabel(s.mode)}</td>
                      <td className="py-2.5 px-2 text-[var(--muted)]">
                        {s.submittedAt ? formatDateTime(s.submittedAt) : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-semibold">
                        {formatMarks(marksH)} / {s.items.length}
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        <Link to={`/results/${s.id}`} className="text-[var(--action)] font-semibold hover:underline no-underline">
                          Results
                        </Link>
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
