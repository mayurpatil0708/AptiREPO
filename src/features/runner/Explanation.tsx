import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Lightbulb } from 'lucide-react'
import { splitExplanationSteps } from '../../utils/blocks.ts'
import { QuestionBody } from '../../components/QuestionBody.tsx'
import { Button } from '../../components/Button.tsx'

export function Explanation({
  explanation,
  open,
  onToggle,
}: {
  explanation: string
  open: boolean
  onToggle: () => void
}) {
  const { steps, hasSteps } = splitExplanationSteps(explanation)
  const [visibleCount, setVisibleCount] = useState(hasSteps ? 1 : steps.length)

  useEffect(() => {
    setVisibleCount(hasSteps ? 1 : steps.length)
  }, [explanation, hasSteps, steps.length])

  return (
    <div className="surface-card overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left font-semibold text-sm text-[var(--ink)] hover:bg-[var(--surface-alt)]/60 cursor-pointer min-h-[48px]"
      >
        <span className="inline-flex items-center gap-2">
          <Lightbulb size={17} className="text-[var(--action)]" aria-hidden="true" />
          <span>Step-by-step explanation</span>
          <span className="text-xs font-normal text-[var(--muted)]">(Key: E)</span>
        </span>
        {open ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
      </button>

      {open && (
        <div className="px-4 pb-4 pt-2 border-t border-[var(--line)] space-y-3">
          {steps.slice(0, visibleCount).map((step, i) => (
            <div key={i} className={hasSteps ? 'p-3 rounded-xl bg-[var(--surface-alt)]/60 border border-[var(--line)]' : ''}>
              <QuestionBody text={step} compact />
            </div>
          ))}
          {hasSteps && visibleCount < steps.length && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => setVisibleCount(c => Math.min(steps.length, c + 1))}>
                Next step ({visibleCount}/{steps.length})
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setVisibleCount(steps.length)}>
                Show all steps
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
