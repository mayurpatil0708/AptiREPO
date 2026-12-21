import { CheckCircle2, XCircle } from 'lucide-react'
import type { Option } from '../domain/models.ts'
import { optionLetter } from '../utils/format.ts'

export interface OptionGroupProps {
  name: string
  options: readonly [string, string, string, string]
  selected: Option | null
  disabled?: boolean
  feedbackCorrectIndex?: Option | null
  onChange: (choice: Option) => void
  legend?: string
}

export function OptionGroup({
  name,
  options,
  selected,
  disabled = false,
  feedbackCorrectIndex = null,
  onChange,
  legend = 'Choose one option',
}: OptionGroupProps) {
  return (
    <fieldset className="m-0 p-0 border-0">
      <legend className="sr-only">{legend}</legend>
      <div className="grid grid-cols-1 gap-2.5">
        {options.map((text, idx) => {
          const optIdx = idx as Option
          const isSelected = selected === optIdx
          const isFeedback = feedbackCorrectIndex !== null
          const isCorrectOpt = isFeedback && feedbackCorrectIndex === optIdx
          const isWrongChosen = isFeedback && isSelected && feedbackCorrectIndex !== optIdx

          let rowClass =
            'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--line-strong)] hover:bg-[var(--surface-alt)]/55'
          if (isCorrectOpt) {
            rowClass = 'border-[var(--success)] bg-[var(--success-bg)]'
          } else if (isWrongChosen) {
            rowClass = 'border-[var(--danger)] bg-[var(--danger-bg)]'
          } else if (isSelected) {
            rowClass = 'border-[var(--action)] bg-[var(--action-soft)]'
          }

          return (
            <label
              key={optIdx}
              className={`group relative flex items-start gap-3.5 px-4 py-3.5 rounded-xl border min-h-[54px] transition-colors ${
                disabled ? 'cursor-default' : 'cursor-pointer'
              } ${rowClass}`}
            >
              <input
                type="radio"
                name={name}
                value={optIdx}
                checked={isSelected}
                disabled={disabled}
                onChange={() => onChange(optIdx)}
                className="sr-only peer"
              />
              <span
                className={`mt-0.5 inline-flex items-center justify-center w-7 h-7 rounded-lg text-[13px] font-bold shrink-0 border transition-colors ${
                  isCorrectOpt
                    ? 'bg-[var(--success)] text-white border-transparent'
                    : isWrongChosen
                      ? 'bg-[var(--danger)] text-[var(--on-danger)] border-transparent'
                      : isSelected
                        ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent'
                        : 'bg-[var(--surface-alt)] text-[var(--ink)] border-[var(--line)] group-hover:border-[var(--action)]'
                }`}
                aria-hidden="true"
              >
                {optionLetter(optIdx)}
              </span>
              <span className="flex-1 text-[1rem] leading-relaxed text-[var(--ink)] whitespace-pre-wrap [overflow-wrap:anywhere] pt-0.5">
                {text}
              </span>
              {isCorrectOpt && (
                <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--success)] shrink-0 pt-1">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">Correct</span>
                </span>
              )}
              {isWrongChosen && (
                <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--danger)] shrink-0 pt-1">
                  <XCircle size={16} aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">Your choice</span>
                </span>
              )}
              <span
                className="pointer-events-none absolute inset-0 rounded-xl peer-focus-visible:outline-[3px] peer-focus-visible:outline-[var(--focus)] peer-focus-visible:outline-offset-2"
                aria-hidden="true"
              />
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
