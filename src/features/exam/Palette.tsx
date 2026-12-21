import { useState } from 'react'
import { Check, Circle, Minus, Star } from 'lucide-react'
import type { ItemState } from '../../domain/models.ts'
import { palette } from '../../domain/rules.ts'

export function Palette({
  items,
  cursor,
  onJump,
  visibleIndices,
  title = 'Question palette',
}: {
  items: readonly ItemState[]
  cursor: number
  onJump: (index: number) => void
  visibleIndices: readonly number[]
  title?: string
}) {
  const [filter, setFilter] = useState<'all' | 'unanswered' | 'marked'>('all')

  const counts = {
    'Answered & marked': 0,
    'Marked for review': 0,
    Answered: 0,
    'Visited, unanswered': 0,
    'Not visited': 0,
  }
  for (const idx of visibleIndices) {
    const it = items[idx]
    if (it) counts[palette(it)]++
  }

  const filtered = visibleIndices.filter(idx => {
    const it = items[idx]!
    if (filter === 'unanswered') return it.choice === null
    if (filter === 'marked') return it.marked
    return true
  })

  return (
    <div className="surface-card p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--ink)]">{title}</h2>
        <span className="text-xs text-[var(--muted)] tabular-nums">
          {counts.Answered + counts['Answered & marked']}/{visibleIndices.length} answered
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs" role="group" aria-label="Filter palette questions">
        {(['all', 'unanswered', 'marked'] as const).map(f => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`px-3 min-h-[44px] rounded-lg border cursor-pointer ${
              filter === f
                ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent font-semibold'
                : 'bg-[var(--surface)] text-[var(--muted)] border-[var(--line)]'
            }`}
          >
            {f === 'all' ? 'All' : f === 'unanswered' ? 'Unanswered' : 'Marked'}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-5 sm:grid-cols-6 xl:grid-cols-5 gap-2" role="group" aria-label="Jump to question">
        {filtered.map(idx => {
          const it = items[idx]!
          const state = palette(it)
          const isCurrent = idx === cursor

          let cls = 'bg-[var(--surface-alt)] text-[var(--muted)] border-[var(--line)]'
          let icon = <Circle size={10} aria-hidden="true" />
          if (state === 'Answered') {
            cls = 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success)]/50'
            icon = <Check size={11} aria-hidden="true" />
          } else if (state === 'Answered & marked') {
            cls = 'bg-[var(--review-bg)] text-[var(--review)] border-[var(--review)]'
            icon = <Star size={11} fill="currentColor" aria-hidden="true" />
          } else if (state === 'Marked for review') {
            cls = 'bg-[var(--review-bg)] text-[var(--review)] border-[var(--review)]/60'
            icon = <Star size={11} aria-hidden="true" />
          } else if (state === 'Visited, unanswered') {
            cls = 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger)]/40'
            icon = <Minus size={11} aria-hidden="true" />
          }

          return (
            <button
              key={idx}
              type="button"
              onClick={() => onJump(idx)}
              aria-current={isCurrent ? 'step' : undefined}
              aria-label={`Question ${idx + 1}, ${state}${isCurrent ? ', current' : ''}`}
              className={`relative min-h-[44px] rounded-lg border flex flex-col items-center justify-center text-xs font-semibold tabular-nums cursor-pointer transition-transform ${cls} ${
                isCurrent ? 'ring-2 ring-[var(--action)] ring-offset-2 ring-offset-[var(--surface)]' : ''
              }`}
            >
              <span>{idx + 1}</span>
              <span className="mt-0.5 leading-none">{icon}</span>
            </button>
          )
        })}
      </div>

      <div className="pt-3 border-t border-[var(--line)] grid grid-cols-1 gap-1.5 text-xs tabular-nums">
        <div className="flex justify-between text-[var(--success)]">
          <span><span aria-hidden="true">✓ </span>Answered</span><strong>{counts.Answered}</strong>
        </div>
        <div className="flex justify-between text-[var(--review)]">
          <span><span aria-hidden="true">★✓ </span>Answered & marked</span><strong>{counts['Answered & marked']}</strong>
        </div>
        <div className="flex justify-between text-[var(--review)]">
          <span><span aria-hidden="true">☆ </span>Marked for review</span><strong>{counts['Marked for review']}</strong>
        </div>
        <div className="flex justify-between text-[var(--danger)]">
          <span><span aria-hidden="true">– </span>Visited, unanswered</span><strong>{counts['Visited, unanswered']}</strong>
        </div>
        <div className="flex justify-between text-[var(--muted)]">
          <span><span aria-hidden="true">○ </span>Not visited</span><strong>{counts['Not visited']}</strong>
        </div>
      </div>
    </div>
  )
}
