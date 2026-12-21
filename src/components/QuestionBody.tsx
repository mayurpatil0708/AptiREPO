import { useMemo, useState } from 'react'
import { parseBlocks } from '../utils/blocks.ts'
import { DataTable } from './DataTable.tsx'
import { Matrix } from './Matrix.tsx'

export function QuestionBody({
  text,
  className = '',
  compact = false,
}: {
  text: string
  className?: string
  compact?: boolean
}) {
  const blocks = useMemo(() => parseBlocks(text), [text])
  const [wrapPre, setWrapPre] = useState(false)

  return (
    <div className={`space-y-3 prose-limit ${compact ? 'text-sm leading-relaxed' : 'question-stem'} ${className}`}>
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'matrix':
            return <Matrix key={idx} rows={block.rows} />
          case 'table':
            return (
              <DataTable
                key={idx}
                headers={block.headers}
                alignments={block.alignments}
                rows={block.rows}
              />
            )
          case 'heading-section':
            return (
              <div
                key={idx}
                className="rounded-xl border border-[var(--line)] bg-[var(--surface-alt)]/60 px-4 py-3 space-y-1"
              >
                <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                  <span className="font-semibold text-[var(--ink)]">{block.label}</span>
                  {block.inline && (
                    <span className="text-[var(--ink)] whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {block.inline}
                    </span>
                  )}
                </div>
                {block.lines.length > 0 && (
                  <div className="space-y-1 pt-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-[var(--ink)]">
                    {block.lines.map((ln, lIdx) => (
                      <div key={lIdx}>{ln}</div>
                    ))}
                  </div>
                )}
              </div>
            )
          case 'pre':
            return (
              <div key={idx} className="space-y-1">
                <div className="flex justify-end">
                  <button
                    type="button"
                    aria-pressed={wrapPre}
                    onClick={() => setWrapPre(w => !w)}
                    className="inline-flex items-center min-h-[44px] px-2 text-xs font-medium text-[var(--action)] hover:underline cursor-pointer"
                  >
                    {wrapPre ? 'Preserve columns' : 'Wrap text'}
                  </button>
                </div>
                <pre
                  tabIndex={wrapPre ? undefined : 0}
                  role={wrapPre ? undefined : 'region'}
                  aria-label={wrapPre ? undefined : 'Formatted question block'}
                  className={`mono-block text-sm p-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] text-[var(--ink)] overflow-x-auto ${
                    wrapPre ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre'
                  }`}
                >
                  {block.text}
                </pre>
              </div>
            )
          case 'paragraph':
          default:
            return (
              <p key={idx} className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-[var(--ink)]">
                {block.text}
              </p>
            )
        }
      })}
    </div>
  )
}
