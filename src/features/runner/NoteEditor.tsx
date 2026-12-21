import { useCallback, useEffect, useRef, useState } from 'react'
import { Flag, Save } from 'lucide-react'
import type { QuestionRef, Snapshot } from '../../domain/models.ts'
import { db } from '../../store/db.ts'
import { describeStorageError, saveNote } from '../../store/repository.ts'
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [loadedId, setLoadedId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)

  const timerRef = useRef<number | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const autofocusedIdRef = useRef<string | null>(null)
  const mountedRef = useRef(true)
  const saveSeqRef = useRef(0)
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved

  const latestRef = useRef({
    text: '',
    flagged: false,
    dirty: false,
    loadedId: null as string | null,
    id: qRef.id,
    qRef,
    snapshot,
  })
  const qRefLatest = useRef(qRef)
  const snapshotLatest = useRef(snapshot)
  qRefLatest.current = qRef
  snapshotLatest.current = snapshot

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const flushPending = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const cur = latestRef.current
    if (!cur.dirty || cur.loadedId !== cur.id) return
    const { qRef: targetRef, snapshot: targetSnap, text: nextText, flagged: nextFlag } = cur
    cur.dirty = false
    const seq = ++saveSeqRef.current
    saveNote(targetRef, nextText, nextFlag, targetSnap)
      .then(() => {
        if (!mountedRef.current || saveSeqRef.current !== seq || latestRef.current.id !== targetRef.id) return
        setStatus('saved')
        setErrorMsg(null)
        onSavedRef.current?.('Note saved locally.')
      })
      .catch(err => {
        if (!mountedRef.current || saveSeqRef.current !== seq || latestRef.current.id !== targetRef.id) return
        latestRef.current.dirty = true
        setStatus('error')
        setErrorMsg(describeStorageError(err))
      })
  }, [])

  useEffect(() => {
    let active = true
    const currentId = qRefLatest.current.id
    setLoadedId(null)
    setLoadError(null)
    setErrorMsg(null)
    setStatus('idle')
    latestRef.current.id = currentId
    latestRef.current.qRef = qRefLatest.current
    latestRef.current.snapshot = snapshotLatest.current
    latestRef.current.loadedId = null
    latestRef.current.dirty = false
    autofocusedIdRef.current = null

    db.notes
      .get(currentId)
      .then(row => {
        if (!active) return
        const nextText = row?.text ?? ''
        const nextFlag = row?.flagged ?? false
        setText(nextText)
        setFlagged(nextFlag)
        latestRef.current.text = nextText
        latestRef.current.flagged = nextFlag
        latestRef.current.dirty = false
        latestRef.current.loadedId = currentId
        setStatus('idle')
        setLoadedId(currentId)
      })
      .catch(err => {
        if (!active) return
        setLoadError(describeStorageError(err))
      })

    return () => {
      active = false
      flushPending()
    }
  }, [qRef.id, loadAttempt, flushPending])

  // Keep latest snapshot/qRef synced for the active item AFTER flush cleanup runs on id changes
  useEffect(() => {
    if (latestRef.current.id === qRef.id) {
      latestRef.current.qRef = qRef
      latestRef.current.snapshot = snapshot
    }
  }, [qRef, snapshot])

  // Focus textarea safely once loaded when rendered inside a Dialog
  useEffect(() => {
    if (loadedId !== qRef.id || autofocusedIdRef.current === qRef.id) return
    const el = textareaRef.current
    if (!el) return
    autofocusedIdRef.current = qRef.id
    const dialog = el.closest('[role="dialog"]')
    if (dialog && (document.activeElement === dialog || !dialog.contains(document.activeElement))) {
      el.focus()
    }
  }, [loadedId, qRef.id])

  const commit = async (nextText: string, nextFlag: boolean, force = false) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (!force && !latestRef.current.dirty) return
    const targetRef = latestRef.current.qRef
    const targetSnap = latestRef.current.snapshot
    latestRef.current.dirty = false
    const seq = ++saveSeqRef.current
    setStatus('saving')
    setErrorMsg(null)
    try {
      await saveNote(targetRef, nextText, nextFlag, targetSnap)
      if (!mountedRef.current || saveSeqRef.current !== seq || latestRef.current.id !== targetRef.id) return
      setStatus('saved')
      onSavedRef.current?.('Note saved locally.')
    } catch (err) {
      if (!mountedRef.current || saveSeqRef.current !== seq || latestRef.current.id !== targetRef.id) return
      latestRef.current.dirty = true
      setStatus('error')
      setErrorMsg(describeStorageError(err))
    }
  }

  const handleText = (val: string) => {
    const clipped = val.slice(0, 4000)
    setText(clipped)
    latestRef.current.text = clipped
    latestRef.current.dirty = true
    setStatus('saving')
    setErrorMsg(null)
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      void commit(latestRef.current.text, latestRef.current.flagged, false)
    }, 300)
  }

  const handleFlagToggle = () => {
    const next = !latestRef.current.flagged
    setFlagged(next)
    latestRef.current.flagged = next
    latestRef.current.dirty = true
    void commit(latestRef.current.text, next, true)
  }

  if (loadError) {
    return (
      <div className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] p-4 space-y-2 text-sm">
        <p className="m-0 text-[var(--ink)] font-medium" role="alert">
          Could not load note: {loadError}
        </p>
        <Button size="sm" variant="secondary" onClick={() => setLoadAttempt(n => n + 1)}>
          Retry
        </Button>
      </div>
    )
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
          className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer ${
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
        ref={textareaRef}
        id={`note-${qRef.id}`}
        data-autofocus
        value={text}
        onChange={e => handleText(e.target.value)}
        onBlur={() => {
          if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current)
            timerRef.current = null
          }
          if (latestRef.current.dirty) {
            void commit(latestRef.current.text, latestRef.current.flagged, false)
          }
        }}
        rows={4}
        maxLength={4000}
        placeholder="Write a shortcut, mistake takeaway, or local issue note (never transmitted)…"
        className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-sm text-[var(--ink)]"
      />
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
        <span role="status" aria-live="polite" className={status === 'error' ? 'text-[var(--danger)]' : ''}>
          {status === 'saving'
            ? 'Saving…'
            : status === 'saved'
              ? 'Saved locally.'
              : status === 'error'
                ? errorMsg || 'Could not save note.'
                : 'Stored privately in this browser only.'}
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={status === 'saving'}
          onClick={() => void commit(latestRef.current.text, latestRef.current.flagged, true)}
        >
          <Save size={14} aria-hidden="true" /> Save note
        </Button>
      </div>
    </div>
  )
}
