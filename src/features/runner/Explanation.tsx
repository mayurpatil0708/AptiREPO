import { useEffect, useId, useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, Lightbulb } from 'lucide-react'
import { splitExplanationSteps } from '../../utils/blocks.ts'
import { QuestionBody } from '../../components/QuestionBody.tsx'
import { Button } from '../../components/Button.tsx'

function parseStepHeading(raw: string): { heading: string | null; body: string } {
  const nl = raw.indexOf('\n')
  if (nl === -1) return { heading: null, body: raw }
  const first = raw.slice(0, nl).trim()
  if (/^Step\s+\d+[:.)]\s+/i.test(first)) {
    return { heading: first, body: raw.slice(nl + 1).trim() }
  }
  return { heading: null, body: raw }
}

function stepAccent(heading: string | null, idx: number): string {
  const label = (heading ?? '').toLowerCase()
  if (label.includes('check') || label.includes('final')) return 'border-l-[var(--success)]'
  if (label.includes('shortcut') || label.includes('mistake') || label.includes('tip')) return 'border-l-[var(--warning)]'
  if (idx === 0 || label.includes('approach')) return 'border-l-[var(--action)]'
  return 'border-l-[var(--line-strong)]'
}

export function Explanation({
  explanation,
  open,
  onToggle,
}: {
  explanation: string
  open: boolean
  onToggle: () => void
}) {
  const panelId = useId()
  const { steps, hasSteps } = useMemo(() => splitExplanationSteps(explanation), [explanation])
  const [stepMode, setStepMode] = useState(false)
  const [visibleCount, setVisibleCount] = useState(steps.length)

  useEffect(() => {
    setStepMode(false)
    setVisibleCount(steps.length)
  }, [explanation, steps.length])

  const toggleStepMode = () => {
    if (stepMode) {
      setStepMode(false)
      setVisibleCount(steps.length)
    } else {
      setStepMode(true)
      setVisibleCount(1)
    }
  }

  return (
    <div className="surface-card overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left font-semibold text-[14px] text-[var(--ink)] hover:bg-[var(--surface-alt)]/60 cursor-pointer min-h-[48px]"
      >
        <span className="inline-flex items-center gap-2">
          <Lightbulb size={17} className="text-[var(--action)]" aria-hidden="true" />
          <span>Detailed explanation</span>
          <span className="text-[13px] font-normal text-[var(--muted)] hidden sm:inline">(Key: E)</span>
        </span>
        {open ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
      </button>

      {open && (
        <div id={panelId} className="px-4 sm:px-5 pb-5 pt-3 border-t border-[var(--line)] space-y-4">
          <div className="divide-y divide-[var(--line)]">
            {steps.slice(0, visibleCount).map((step, i) => {
              const { heading, body } = parseStepHeading(step)
              return (
                <div
                  key={i}
                  className={`py-3 first:pt-1 last:pb-1 ${hasSteps ? `pl-3.5 border-l-2 ${stepAccent(heading, i)}` : ''}`}
                >
                  {heading && (
                    <div className="text-[13px] font-bold text-[var(--ink)] mb-1.5 tracking-tight">
                      {heading}
                    </div>
                  )}
                  <QuestionBody text={body} compact />
                </div>
              )
            })}
          </div>

          {hasSteps && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {stepMode && visibleCount < steps.length && (
                <Button size="sm" variant="primary" onClick={() => setVisibleCount(c => Math.min(steps.length, c + 1))}>
                  Next step ({visibleCount}/{steps.length})
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={toggleStepMode}>
                {stepMode ? 'Show all steps' : 'Reveal step by step'}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
