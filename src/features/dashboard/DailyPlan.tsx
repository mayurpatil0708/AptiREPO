import { useMemo, useState } from 'react'
import { Flame, Table2, CalendarDays } from 'lucide-react'
import { buildHeatmapWeeks, localDay } from '../../utils/dates.ts'

export function ActivityHeatmap({
  countsByDay,
}: {
  countsByDay: Map<string, number>
}) {
  const [showTable, setShowTable] = useState(false)
  const today = localDay()
  const weeks = useMemo(() => buildHeatmapWeeks(today), [today])
  const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

  const bucket = (n: number) => {
    if (n <= 0) return 'var(--heat-0)'
    if (n <= 4) return 'var(--heat-1)'
    if (n <= 9) return 'var(--heat-2)'
    if (n <= 19) return 'var(--heat-3)'
    return 'var(--heat-4)'
  }

  const activeRows = useMemo(() => {
    const out: { day: string; count: number }[] = []
    for (const col of weeks) {
      for (const d of col) {
        if (d <= today && (countsByDay.get(d) ?? 0) > 0) {
          out.push({ day: d, count: countsByDay.get(d) ?? 0 })
        }
      }
    }
    return out.reverse()
  }, [weeks, countsByDay, today])

  const total12w = useMemo(() => {
    let sum = 0
    for (const col of weeks) {
      for (const d of col) {
        if (d <= today) sum += countsByDay.get(d) ?? 0
      }
    }
    return sum
  }, [weeks, countsByDay, today])

  return (
    <div className="surface-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[var(--action-soft)] text-[var(--action)] flex items-center justify-center">
            <CalendarDays size={16} aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[var(--ink)] m-0 leading-tight">Activity (12 weeks)</h2>
            <p className="text-[13px] text-[var(--muted)] tabular-nums m-0">{total12w} unique questions answered</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowTable(s => !s)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-lg border border-[var(--line)] bg-[var(--surface-alt)]/60 hover:bg-[var(--surface-alt)] text-xs font-semibold text-[var(--ink)] cursor-pointer transition-colors"
        >
          <Table2 size={13} aria-hidden="true" />
          <span>{showTable ? 'Heatmap' : 'Table'}</span>
        </button>
      </div>

      {!showTable ? (
        <div
          className="space-y-3 overflow-x-auto pb-1"
          tabIndex={0}
          role="region"
          aria-label="12-week activity heatmap"
        >
          <div
            className="inline-grid grid-cols-[auto_repeat(12,minmax(16px,22px))] gap-1.5 items-center"
            role="img"
            aria-label={`12-week activity heatmap: ${total12w} unique questions answered. Switch to Table view for daily details.`}
          >
            {dayLabels.map((dl, rIdx) => (
              <div key={dl} className="contents">
                <span aria-hidden="true" className="text-[12px] font-medium text-[var(--muted)] pr-2 text-right">{dl}</span>
                {weeks.map((col, wIdx) => {
                  const date = col[rIdx]!
                  const isFuture = date > today
                  const count = countsByDay.get(date) ?? 0
                  return (
                    <div
                      key={`${wIdx}-${rIdx}`}
                      title={isFuture ? `${date}: future` : `${date}: ${count} unique answered`}
                      aria-hidden="true"
                      className={`w-4 h-4 sm:w-5 sm:h-5 rounded-[5px] border border-[var(--line)]/50 transition-transform duration-150 hover:scale-110 ${
                        isFuture ? 'opacity-25 hover:scale-100' : ''
                      } ${date === today ? 'ring-2 ring-[var(--action)] ring-offset-1 ring-offset-[var(--surface)]' : ''}`}
                      style={{ backgroundColor: isFuture ? 'var(--heat-0)' : bucket(count) }}
                    />
                  )
                })}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--muted)]">
            <span>Less</span>
            {[0, 2, 7, 15, 22].map(n => (
              <span
                key={n}
                className="inline-block w-3.5 h-3.5 rounded-[4px] border border-[var(--line)]/50"
                style={{ backgroundColor: bucket(n) }}
                aria-hidden="true"
              />
            ))}
            <span>More (0 · 1–4 · 5–9 · 10–19 · 20+)</span>
          </div>
        </div>
      ) : (
        <div className="data-table-scroll max-h-60 overflow-y-auto">
          <table className="w-full text-sm border-collapse tabular-nums">
            <thead>
              <tr className="bg-[var(--surface-alt)] border-b border-[var(--line)]">
                <th scope="col" className="text-left px-3 py-2 font-semibold">Date</th>
                <th scope="col" className="text-right px-3 py-2 font-semibold">Unique answered</th>
              </tr>
            </thead>
            <tbody>
              {activeRows.length === 0 ? (
                <tr>
                  <td colSpan={2} className="px-3 py-5 text-center text-[var(--muted)]">
                    No answered activity in the past 12 weeks yet.
                  </td>
                </tr>
              ) : (
                activeRows.map(r => (
                  <tr key={r.day} className="border-b last:border-b-0 border-[var(--line)]">
                    <td className="px-3 py-1.5">{r.day}</td>
                    <td className="px-3 py-1.5 text-right font-semibold">{r.count}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function StreakBadge({ days }: { days: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--warning-bg)] text-[var(--warning)] text-xs font-bold tabular-nums border border-[var(--warning)]/35 shadow-[var(--shadow-xs)]">
      <Flame size={14} aria-hidden="true" />
      <span>{days} {days === 1 ? 'day' : 'days'} streak</span>
    </span>
  )
}
