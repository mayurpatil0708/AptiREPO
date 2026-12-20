import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Download, Printer } from 'lucide-react'
import { db } from '../store/db.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import { computeAllTimeProgress, computeSummaryStats } from '../features/analytics/aggregate.ts'
import { buildAttemptsCsv, downloadCsv } from '../features/analytics/export.ts'
import { formatDateTime } from '../utils/dates.ts'
import { formatPct, formatScore } from '../utils/format.ts'
import { Button } from '../components/Button.tsx'

export default function Report() {
  const { manifest } = useCatalog()
  const attempts = useLiveQuery(() => db.attempts.toArray(), [], [])
  const stats = useMemo(() => computeSummaryStats(attempts), [attempts])
  const allTime = useMemo(() => (manifest ? computeAllTimeProgress(attempts, manifest) : null), [manifest, attempts])

  return (
    <div className="report-shell max-w-4xl mx-auto p-6 sm:p-10 space-y-6 bg-[var(--surface)] min-h-dvh text-[var(--ink)]">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print border-b border-[var(--line)] pb-4">
        <Link to="/analytics" className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)]">
          <ArrowLeft size={16} aria-hidden="true" /> Back to Analytics
        </Link>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            disabled={!manifest || attempts.length === 0}
            onClick={() => {
              if (!manifest) return
              downloadCsv(buildAttemptsCsv(attempts, manifest))
            }}
          >
            <Download size={16} aria-hidden="true" /> Export CSV
          </Button>
          <Button variant="primary" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Print report
          </Button>
        </div>
      </div>

      <header className="space-y-1">
        <h1 className="text-2xl font-bold m-0">CCPP Aptitude Studio · Personal Study Report</h1>
        <p className="text-sm text-[var(--muted)] m-0">
          Prepared {formatDateTime(Date.now())}
          {manifest ? ` · ${manifest.total.toLocaleString()} questions across ${manifest.topics.length} topics` : ''}
        </p>
      </header>

      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
        <div className="p-3.5 rounded-xl border border-[var(--line)]">
          <div className="text-xs text-[var(--muted)]">Readiness</div>
          <div className="text-xl font-bold">{formatScore(allTime?.readinessScore ?? 0, 1)}/100</div>
        </div>
        <div className="p-3.5 rounded-xl border border-[var(--line)]">
          <div className="text-xs text-[var(--muted)]">Accuracy</div>
          <div className="text-xl font-bold">{stats.accuracy !== null ? `${stats.accuracy.toFixed(1)}%` : '—'}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-[var(--line)]">
          <div className="text-xs text-[var(--muted)]">Unique answered</div>
          <div className="text-xl font-bold">{allTime?.totalDistinct ?? 0}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-[var(--line)]">
          <div className="text-xs text-[var(--muted)]">Avg time</div>
          <div className="text-xl font-bold">{stats.avgActiveSec !== null ? `${stats.avgActiveSec.toFixed(0)} s` : '—'}</div>
        </div>
      </section>

      {manifest && allTime && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold m-0">Topic mastery summary</h2>
          <table className="w-full text-sm border-collapse tabular-nums border border-[var(--line)]">
            <thead>
              <tr className="bg-[var(--surface-alt)] border-b border-[var(--line)]">
                <th scope="col" className="text-left px-3 py-2">Topic</th>
                <th scope="col" className="text-left px-3 py-2">Section</th>
                <th scope="col" className="text-right px-3 py-2">Easy</th>
                <th scope="col" className="text-right px-3 py-2">Medium</th>
                <th scope="col" className="text-right px-3 py-2">Hard</th>
                <th scope="col" className="text-right px-3 py-2">Mastery</th>
              </tr>
            </thead>
            <tbody>
              {manifest.topics.map(t => {
                const tp = allTime.byTopic.get(t.key)!
                return (
                  <tr key={t.key} className="border-b border-[var(--line)]">
                    <td className="px-3 py-1.5 font-medium">{t.topic}</td>
                    <td className="px-3 py-1.5 text-xs text-[var(--muted)]">{t.section === 'Quantitative Aptitude' ? 'Quant' : 'Reasoning'}</td>
                    <td className="px-3 py-1.5 text-right">{formatPct(tp.byDifficulty.easy.c, tp.byDifficulty.easy.n)}</td>
                    <td className="px-3 py-1.5 text-right">{formatPct(tp.byDifficulty.medium.c, tp.byDifficulty.medium.n)}</td>
                    <td className="px-3 py-1.5 text-right">{formatPct(tp.byDifficulty.hard.c, tp.byDifficulty.hard.n)}</td>
                    <td className="px-3 py-1.5 text-right font-semibold">{formatScore(tp.mastery)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}
