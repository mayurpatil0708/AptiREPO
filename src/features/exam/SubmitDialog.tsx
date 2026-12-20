import type { ItemState } from '../../domain/models.ts'
import { palette } from '../../domain/rules.ts'
import { formatClock } from '../../utils/dates.ts'
import { Dialog } from '../../components/Dialog.tsx'
import { Button } from '../../components/Button.tsx'

export function SubmitDialog({
  open,
  items,
  remainingMs,
  timed,
  submitting,
  onClose,
  onConfirm,
}: {
  open: boolean
  items: readonly ItemState[]
  remainingMs: number
  timed: boolean
  submitting: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const counts = {
    'Answered & marked': 0,
    'Marked for review': 0,
    Answered: 0,
    'Visited, unanswered': 0,
    'Not visited': 0,
  }
  for (const it of items) {
    counts[palette(it)]++
  }

  return (
    <Dialog
      open={open}
      title="Submit test?"
      description="Correctness and explanations will be revealed only after submission."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={submitting} onClick={onClose}>
            Return to test
          </Button>
          <Button variant="primary" loading={submitting} onClick={onConfirm}>
            Confirm & submit
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm tabular-nums">
        {timed && (
          <p className="m-0 text-[var(--muted)]">
            Remaining time: <strong className="text-[var(--ink)]">{formatClock(remainingMs)}</strong>
          </p>
        )}
        <div className="rounded-xl border border-[var(--line)] divide-y divide-[var(--line)]">
          <div className="flex justify-between px-3.5 py-2">
            <span>Answered</span><strong>{counts.Answered}</strong>
          </div>
          <div className="flex justify-between px-3.5 py-2">
            <span>Answered & marked</span><strong>{counts['Answered & marked']}</strong>
          </div>
          <div className="flex justify-between px-3.5 py-2 text-[var(--review)]">
            <span>Marked (blank)</span><strong>{counts['Marked for review']}</strong>
          </div>
          <div className="flex justify-between px-3.5 py-2 text-[var(--muted)]">
            <span>Visited, unanswered</span><strong>{counts['Visited, unanswered']}</strong>
          </div>
          <div className="flex justify-between px-3.5 py-2 text-[var(--muted)]">
            <span>Not visited</span><strong>{counts['Not visited']}</strong>
          </div>
        </div>
        <p className="text-xs text-[var(--muted)] m-0">
          All answered items (including marked ones) are graded. Blanks earn 0 marks and never enter your wrong-answer queue.
        </p>
      </div>
    </Dialog>
  )
}
