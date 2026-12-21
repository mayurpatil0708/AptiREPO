import { CheckCircle2, MinusCircle, XCircle } from 'lucide-react'
import type { Option } from '../domain/models.ts'
import { optionLetter } from '../utils/format.ts'

export function AnswerReview({
  options,
  chosen,
  correctIndex,
}: {
  options: readonly [string, string, string, string]
  chosen: Option | null
  correctIndex: Option
}) {
  return (
    <div className="space-y-2.5" role="list" aria-label="Answer comparison">
      {options.map((text, idx) => {
        const optIdx = idx as Option
        const isCorrect = optIdx === correctIndex
        const isChosen = optIdx === chosen
        const isWrong = isChosen && !isCorrect

        let style = 'border-[var(--line)] bg-[var(--surface)]'
        if (isCorrect) style = 'border-[var(--success)] bg-[var(--success-bg)]'
        else if (isWrong) style = 'border-[var(--danger)] bg-[var(--danger-bg)]'

        return (
          <div
            key={optIdx}
            role="listitem"
            className={`flex items-start gap-3 p-3.5 rounded-xl border-2 ${style}`}
          >
            <span
              className={`mt-0.5 inline-flex items-center justify-center w-7 h-7 rounded-lg text-sm font-bold shrink-0 ${
                isCorrect
                  ? 'bg-[var(--success)] text-white'
                  : isWrong
                    ? 'bg-[var(--danger)] text-[var(--on-danger)]'
                    : 'bg-[var(--surface-alt)] text-[var(--ink)] border border-[var(--line)]'
              }`}
              aria-hidden="true"
            >
              {optionLetter(optIdx)}
            </span>
            <span className="flex-1 text-base text-[var(--ink)] whitespace-pre-wrap [overflow-wrap:anywhere] pt-0.5">
              {text}
            </span>
            <span className="shrink-0 flex items-center gap-1 text-xs font-semibold pt-1">
              {isCorrect && isChosen && (
                <span className="inline-flex items-center gap-1 text-[var(--success)]">
                  <CheckCircle2 size={16} aria-hidden="true" /> Correct · Your answer
                </span>
              )}
              {isCorrect && !isChosen && (
                <span className="inline-flex items-center gap-1 text-[var(--success)]">
                  <CheckCircle2 size={16} aria-hidden="true" /> Correct answer
                </span>
              )}
              {isWrong && (
                <span className="inline-flex items-center gap-1 text-[var(--danger)]">
                  <XCircle size={16} aria-hidden="true" /> Your answer
                </span>
              )}
            </span>
          </div>
        )
      })}
      {chosen === null && (
        <p className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--muted)] pt-1">
          <MinusCircle size={16} aria-hidden="true" /> You left this question unanswered (blank).
        </p>
      )}
    </div>
  )
}
