export function Matrix({ rows, caption = 'Number matrix' }: { rows: string[][]; caption?: string }) {
  return (
    <div className="my-3 overflow-x-auto" role="region" tabIndex={0} aria-label={caption}>
      <table className="matrix-grid" aria-label={caption}>
        <caption className="sr-only">{caption}</caption>
        <tbody>
          {rows.map((row, rIdx) => (
            <tr key={rIdx}>
              {row.map((cell, cIdx) => (
                <td
                  key={cIdx}
                  className={cell === '?' ? 'text-[var(--action)] font-bold' : 'text-[var(--ink)]'}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
