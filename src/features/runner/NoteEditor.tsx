import { useEffect, useRef, useState } from 'react'
import { Flag, Save } from 'lucide-react'
import type { QuestionRef, Snapshot } from '../../domain/models.ts'
import { db } from '../../store/db.ts'
import { saveNote } from '../../store/repository.ts'
import { Button } from '../../components/Button.tsx'

export function NoteEditor({
  qRef,
  snapshot,
  onSaved,
}: {
  qRef: QuestionRef
  snapshot?: Snapshot
  onSaved?: (msg: string) => void
}) {
  const [text, setText] = useState('')
  const [flagged, setFlagged] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [loadedId, setLoadedId] = useState<string | null>(null)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    let active = true
    setLoadedId(null)
    db.notes.get(qRef.id).then(row => {
      if (!active) return
      setText(row?.text ?? '')
      setFlagged(row?.flagged ?? false)
      setStatus('idle')
      setLoadedId(qRef.id)
    })
    return () => {
      active = false
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [qRef.id])

  const commit = async (nextText: string, nextFlag: boolean) => {
    setStatus('saving')
    try {
      await saveNote(qRef, nextText, nextFlag, snapshot)
      setStatus('saved')
      onSaved?.('Note saved locally.')
    } catch {
      setStatus('error')
    }
  }

  const handleText = (val: string) => {
    const clipped = val.slice(0, 4000)
    setText(clipped)
    setStatus('saving')
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      commit(clipped, flagged)
    }, 300)
  }

  const handleFlagToggle = () => {
    const next = !flagged
    setFlagged(next)
    if (timerRef.current) window.clearTimeout(timerRef.current)
    commit(text, next)
  }

  if (loadedId !== qRef.id) return null

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={`note-${qRef.id}`} className="text-sm font-semibold text-[var(--ink)]">
          Personal note ({text.length}/4000)
        </label>
        <button
          type="button"
          aria-pressed={flagged}
          onClick={handleFlagToggle}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-xl border text-xs font-semibold cursor-pointer ${
            flagged
              ? 'bg-[var(--warning-bg)] border-[var(--warning)] text-[var(--warning)]'
              : 'bg-[var(--surface)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          <Flag size={14} aria-hidden="true" />
          <span>{flagged ? 'Flagged locally' : 'Flag question issue'}</span>
        </button>
      </div>
      <textarea
        id={`note-${qRef.id}`}
        value={text}
        onChange={e => handleText(e.target.value)}
        onBlur={() => {
          if (timerRef.current) window.clearTimeout(timerRef.current)
          commit(text, flagged)
        }}
        rows={4}
        maxLength={4000}
        placeholder="Write a shortcut, mistake takeaway, or local issue note (never transmitted)…"
        className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-sm text-[var(--ink)]"
      />
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
        <span>
          {status === 'saving'
            ? 'Saving…'
            : status === 'saved'
              ? 'Saved locally.'
              : status === 'error'
                ? 'Could not save note.'
                : 'Stored privately in this browser only.'}
        </span>
        <Button size="sm" variant="secondary" onClick={() => commit(text, flagged)}>
          <Save size={14} /> Save note
        </Button>
      </div>
    </div>
  )
}
