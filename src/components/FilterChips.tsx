import { useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'

export interface ChipItem {
  label: string
  count: number
}

export function FilterChips({
  items,
  selected,
  onToggle,
  onClear,
  onSelectAll,
  placeholder = 'Find a subtopic…',
}: {
  items: readonly ChipItem[]
  selected: readonly string[]
  onToggle: (label: string) => void
  onClear: () => void
  onSelectAll?: () => void
  placeholder?: string
}) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)

  const selSet = useMemo(() => new Set(selected), [selected])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(it => it.label.toLowerCase().includes(q))
  }, [items, query])

  const INITIAL_LIMIT = 14
  const visible = expanded || query.trim() ? filtered : filtered.slice(0, INITIAL_LIMIT)
  const hiddenCount = filtered.length - visible.length

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
          />
        </div>
        <button
          type="button"
          onClick={onClear}
          className="btn-touch min-h-[44px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)] cursor-pointer"
        >
          All ({items.length})
        </button>
        {onSelectAll && filtered.length > 0 && (
          <button
            type="button"
            onClick={onSelectAll}
            className="btn-touch min-h-[44px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            Select visible
          </button>
        )}
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[var(--muted)] mr-1">Selected ({selected.length}):</span>
          {selected.map(label => (
            <button
              key={label}
              type="button"
              onClick={() => onToggle(label)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-full bg-[var(--action)] text-[var(--on-action)] font-medium cursor-pointer"
              aria-label={`Remove subtopic ${label}`}
            >
              <span>{label}</span>
              <X size={13} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Subtopic filter chips">
        {visible.map(item => {
          const isSel = selSet.has(item.label)
          const disabled = item.count === 0 && !isSel
          return (
            <button
              key={item.label}
              type="button"
              aria-pressed={isSel}
              disabled={disabled}
              onClick={() => onToggle(item.label)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-xl border text-sm transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                isSel
                  ? 'bg-[var(--action-soft)] border-[var(--action)] text-[var(--ink)] font-semibold'
                  : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink)] hover:bg-[var(--surface-alt)]'
              }`}
            >
              <span>{item.label}</span>
              <span className="text-xs tabular-nums text-[var(--muted)] px-1.5 py-0.5 rounded-md bg-[var(--surface-alt)]">
                {item.count}
              </span>
            </button>
          )
        })}
        {filtered.length === 0 && (
          <p className="text-sm text-[var(--muted)] py-2">No subtopics match “{query}”.</p>
        )}
      </div>

      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="inline-flex items-center min-h-[44px] text-sm font-medium text-[var(--action)] hover:underline cursor-pointer"
        >
          Show all {filtered.length} subtopics ({hiddenCount} more)
        </button>
      )}
      {expanded && !query.trim() && filtered.length > INITIAL_LIMIT && (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="inline-flex items-center min-h-[44px] text-sm font-medium text-[var(--action)] hover:underline cursor-pointer"
        >
          Show fewer
        </button>
      )}
    </div>
  )
}
