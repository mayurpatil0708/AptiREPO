import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Download, Printer } from 'lucide-react'
import { db } from '../store/db.ts'
import { DEFAULT_PROFILE } from '../store/profile.ts'
import { describeStorageError } from '../store/repository.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import {
  computeAllTimeProgress,
  computeSummaryStats,
  filterAttempts,
} from '../features/analytics/aggregate.ts'
import { buildAttemptsCsv, downloadCsv } from '../features/analytics/export.ts'
import { formatDateTime } from '../utils/dates.ts'
import { formatPct, formatScore } from '../utils/format.ts'
import { Button } from '../components/Button.tsx'
import { Banner, SkeletonCard } from '../components/Status.tsx'
import { useToast } from '../components/Toast.tsx'

export default function Report() {
  const { manifest, loading, error, retry } = useCatalog()
  const { push } = useToast()
  const [windowDays, setWindowDays] = useState<number | 'all'>('all')
  const preparedAt = useMemo(() => Date.now(), [])
  const attempts = useLiveQuery(() => db.attempts.toArray(), [], [])
  const profile = useLiveQuery(() => db.profile.get('profile'), [], DEFAULT_PROFILE)

  const scoped = useMemo(
    () =>
      manifest
        ? filterAttempts(attempts, manifest, { windowDays, section: 'all', topicKey: 'all', mode: 'all' })
        : [],
    [manifest, attempts, windowDays],
  )
  const stats = useMemo(() => computeSummaryStats(scoped), [scoped])
  const allTime = useMemo(() => (manifest ? computeAllTimeProgress(attempts, manifest) : null), [manifest, attempts])

  const sectionSplit = useMemo(() => {
    const q = scoped.filter(a => a.correct !== null && a.ref.topicKey.startsWith('q-'))
    const r = scoped.filter(a => a.correct !== null && a.ref.topicKey.startsWith('r-'))
    const qc = q.filter(a => a.correct).length
    const rc = r.filter(a => a.correct).length
    return {
      quant: { c: qc, n: q.length, avgSec: q.length ? q.reduce((s, a) => s + a.activeMs, 0) / q.length / 1000 : null },
      reason: { c: rc, n: r.length, avgSec: r.length ? r.reduce((s, a) => s + a.activeMs, 0) / r.length / 1000 : null },
    }
  }, [scoped])

  const strengthsAndWeak = useMemo(() => {
    if (!manifest) return { strengths: [], improve: [] }
    const byTopic = new Map<string, { name: string; c: number; n: number; ms: number }>()
    for (const a of scoped) {
      if (a.correct === null) continue
      const g = byTopic.get(a.ref.topicKey) ?? {
        name: manifest.topics.find(t => t.key === a.ref.topicKey)?.topic ?? a.ref.topicKey,
        c: 0,
        n: 0,
        ms: 0,
      }
      g.n++
      if (a.correct) g.c++
      g.ms += a.activeMs
      byTopic.set(a.ref.topicKey, g)
    }
    const eligible = Array.from(byTopic.entries())
      .map(([key, v]) => ({ key, ...v, acc: (100 * v.c) / v.n, avgSec: v.ms / v.n / 1000 }))
      .filter(x => x.n >= 3)
    const strengths = [...eligible].sort((a, b) => b.acc - a.acc || b.n - a.n).slice(0, 3)
    const improve = [...eligible].filter(x => x.acc < 75).sort((a, b) => a.acc - b.acc || b.n - a.n).slice(0, 3)
    return { strengths, improve }
  }, [manifest, scoped])

  const handleExportCsv = () => {
    if (!manifest) return
    try {
      downloadCsv(buildAttemptsCsv(scoped, manifest))
      push({ tone: 'success', title: 'CSV report exported' })
    } catch (err) {
      push({ tone: 'danger', title: 'CSV export failed', description: describeStorageError(err) })
    }
  }

  const periodLabel = windowDays === 'all' ? 'All time' : `Last ${windowDays} days`
  const studentName = profile?.name?.trim()

  return (
    <main className="report-shell max-w-4xl mx-auto p-4 sm:p-8 lg:p-10 space-y-6 bg-[var(--surface)] min-h-dvh text-[var(--ink)]">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print border-b border-[var(--line)] pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/analytics" className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)] no-underline min-h-[44px]">
            <ArrowLeft size={16} aria-hidden="true" /> Back to Analytics
          </Link>
          <select
            aria-label="Report period"
            value={String(windowDays)}
            onChange={e => setWindowDays(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            className="min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--ink)]"
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="all">All time</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            className="min-h-[44px]"
            disabled={!manifest || scoped.length === 0}
            onClick={handleExportCsv}
          >
            <Download size={16} aria-hidden="true" /> Export CSV
          </Button>
          <Button variant="primary" className="min-h-[44px]" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Print report
          </Button>
        </div>
      </div>

      {error && !manifest && (
        <div className="no-print">
          <Banner tone="danger" title="Catalog unavailable" action={<Button size="sm" onClick={retry}>Retry</Button>}>
            {error}
          </Banner>
        </div>
      )}

      <header className="space-y-1 border-b border-[var(--line)] pb-4">
        <h1 className="text-2xl font-bold m-0">
          CCPP Aptitude Studio · Personal Study Report
        </h1>
        <p className="text-sm text-[var(--muted)] m-0">
          {studentName ? `${studentName} · ` : ''}Period: {periodLabel} · Prepared {formatDateTime(preparedAt)}
          {manifest ? ` · ${manifest.total.toLocaleString()} questions across ${manifest.topics.length} topics` : ''}
        </p>
      </header>

      {loading && !manifest ? (
        <SkeletonCard lines={6} />
      ) : (
        <>
          <section aria-label="Key metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="p-3.5 rounded-xl border border-[var(--line)]">
              <div className="text-xs text-[var(--muted)]">Readiness (all time)</div>
              <div className="text-xl font-bold">{allTime ? `${formatScore(allTime.readinessScore, 1)}/100` : '—'}</div>
            </div>
            <div className="p-3.5 rounded-xl border border-[var(--line)]">
              <div className="text-xs text-[var(--muted)]">Accuracy ({periodLabel})</div>
              <div className="text-xl font-bold">{stats.accuracy !== null ? `${stats.accuracy.toFixed(1)}%` : '—'}</div>
              <div className="text-[11px] text-[var(--muted)]">{stats.correct}/{stats.answered} answered</div>
            </div>
            <div className="p-3.5 rounded-xl border border-[var(--line)]">
              <div className="text-xs text-[var(--muted)]">Unique answered (all time)</div>
              <div className="text-xl font-bold">{allTime ? allTime.totalDistinct : '—'}</div>
            </div>
            <div className="p-3.5 rounded-xl border border-[var(--line)]">
              <div className="text-xs text-[var(--muted)]">Avg time ({periodLabel})</div>
              <div className="text-xl font-bold">{stats.avgActiveSec !== null ? `${stats.avgActiveSec.toFixed(0)} s` : '—'}</div>
            </div>
          </section>

          <section aria-label="Subject performance" className="grid grid-cols-1 sm:grid-cols-2 gap-3 tabular-nums">
            <div className="p-4 rounded-xl border border-[var(--line)] space-y-1">
              <h2 className="text-sm font-bold m-0">Quantitative Aptitude</h2>
              <p className="text-sm text-[var(--muted)] m-0">
                Accuracy: <strong className="text-[var(--ink)]">{formatPct(sectionSplit.quant.c, sectionSplit.quant.n)}</strong> ({sectionSplit.quant.c}/{sectionSplit.quant.n})
                {sectionSplit.quant.avgSec !== null ? ` · Avg ${sectionSplit.quant.avgSec.toFixed(0)} s/Q` : ''}
              </p>
            </div>
            <div className="p-4 rounded-xl border border-[var(--line)] space-y-1">
              <h2 className="text-sm font-bold m-0">Reasoning Aptitude</h2>
              <p className="text-sm text-[var(--muted)] m-0">
                Accuracy: <strong className="text-[var(--ink)]">{formatPct(sectionSplit.reason.c, sectionSplit.reason.n)}</strong> ({sectionSplit.reason.c}/{sectionSplit.reason.n})
                {sectionSplit.reason.avgSec !== null ? ` · Avg ${sectionSplit.reason.avgSec.toFixed(0)} s/Q` : ''}
              </p>
            </div>
          </section>

          {(strengthsAndWeak.strengths.length > 0 || strengthsAndWeak.improve.length > 0) && (
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-[var(--line)] space-y-2">
                <h2 className="text-sm font-bold m-0">Strengths (3+ answered)</h2>
                {strengthsAndWeak.strengths.length === 0 ? (
                  <p className="text-xs text-[var(--muted)] m-0">Answer at least 3 questions in a topic to identify strengths.</p>
                ) : (
                  <ul className="list-disc pl-5 m-0 space-y-1 text-sm">
                    {strengthsAndWeak.strengths.map(x => (
                      <li key={x.key}>
                        <strong>{x.name}</strong> — {x.acc.toFixed(0)}% ({x.c}/{x.n}, avg {x.avgSec.toFixed(0)} s)
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="p-4 rounded-xl border border-[var(--line)] space-y-2">
                <h2 className="text-sm font-bold m-0">Focus areas &amp; next steps</h2>
                {strengthsAndWeak.improve.length === 0 ? (
                  <p className="text-xs text-[var(--muted)] m-0">No weak topics under 75% accuracy in this period with 3+ attempts.</p>
                ) : (
                  <ul className="list-disc pl-5 m-0 space-y-1 text-sm">
                    {strengthsAndWeak.improve.map(x => (
                      <li key={x.key}>
                        <strong>{x.name}</strong> — {x.acc.toFixed(0)}% ({x.c}/{x.n}). Revisit explanations and practice 10 unattempted questions.
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          {manifest && allTime && (
            <section className="space-y-2">
              <h2 className="text-base font-semibold m-0">All-time topic mastery summary</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse tabular-nums border border-[var(--line)]">
                  <thead>
                    <tr className="bg-[var(--surface-alt)] border-b border-[var(--line)]">
                      <th scope="col" className="text-left px-3 py-2">Topic</th>
                      <th scope="col" className="text-left px-3 py-2">Section</th>
                      <th scope="col" className="text-right px-3 py-2">Easy</th>
                      <th scope="col" className="text-right px-3 py-2">Medium</th>
                      <th scope="col" className="text-right px-3 py-2">Hard</th>
                      <th scope="col" className="text-right px-3 py-2">Solved</th>
                      <th scope="col" className="text-right px-3 py-2">Mastery</th>
                    </tr>
                  </thead>
                  <tbody>
                    {manifest.topics.map(t => {
                      const tp = allTime.byTopic.get(t.key)!
                      const solved = tp.byDifficulty.easy.n + tp.byDifficulty.medium.n + tp.byDifficulty.hard.n
                      return (
                        <tr key={t.key} className="border-b border-[var(--line)]">
                          <td className="px-3 py-1.5 font-medium">{t.topic}</td>
                          <td className="px-3 py-1.5 text-xs text-[var(--muted)]">{t.section === 'Quantitative Aptitude' ? 'Quant' : 'Reasoning'}</td>
                          <td className="px-3 py-1.5 text-right">{formatPct(tp.byDifficulty.easy.c, tp.byDifficulty.easy.n)}</td>
                          <td className="px-3 py-1.5 text-right">{formatPct(tp.byDifficulty.medium.c, tp.byDifficulty.medium.n)}</td>
                          <td className="px-3 py-1.5 text-right">{formatPct(tp.byDifficulty.hard.c, tp.byDifficulty.hard.n)}</td>
                          <td className="px-3 py-1.5 text-right">{solved}</td>
                          <td className="px-3 py-1.5 text-right font-semibold">{formatScore(tp.mastery)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </main>
  )
}
