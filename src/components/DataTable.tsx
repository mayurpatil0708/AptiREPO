import { useEffect, useRef, useState } from 'react'
import type { Align } from '../utils/blocks.ts'

export function DataTable({
  headers,
  alignments,
  rows,
  caption = 'Data table',
}: {
  headers: string[]
  alignments: Align[]
  rows: string[][]
  caption?: string
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const check = () => setOverflows(el.scrollWidth > el.clientWidth + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [headers, rows])

  const alignClass = (a: Align | undefined) =>
    a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left'

  return (
    <div className="my-3">
      <div
        ref={wrapRef}
        className="data-table-scroll"
        tabIndex={overflows ? 0 : undefined}
        role={overflows ? 'region' : undefined}
        aria-label={overflows ? `${caption}, scrollable` : undefined}
      >
        <table className="w-full border-collapse text-sm tabular-nums">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="bg-[var(--surface-alt)] border-b border-[var(--line)]">
              {headers.map((h, i) => (
                <th
                  key={i}
                  scope="col"
                  className={`px-3.5 py-2.5 font-semibold text-[var(--ink)] whitespace-nowrap ${alignClass(alignments[i])}`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="border-b last:border-b-0 border-[var(--line)] hover:bg-[var(--surface-alt)]/40"
              >
                {row.map((cell, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-3.5 py-2 text-[var(--ink)] whitespace-nowrap ${cIdx === 0 ? 'font-medium' : ''} ${alignClass(alignments[cIdx])}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {overflows && (
        <p className="text-xs text-[var(--muted)] mt-1">Scroll horizontally to view all columns.</p>
      )}
    </div>
  )
}
