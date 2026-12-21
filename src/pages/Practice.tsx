import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Grid2x2,
  Keyboard,
  Maximize2,
  Minimize2,
  Pencil,
  StickyNote,
  XCircle,
} from 'lucide-react'
import type { Confidence, Option } from '../domain/models.ts'
import { MISTAKE_CATEGORIES, MISTAKE_META, type MistakeCategory } from '../domain/extended.ts'
import { db } from '../store/db.ts'
import { useSettings } from '../hooks/useSettings.ts'
import { removeMistakeTag, saveMistakeTag } from '../store/profile.ts'
import {
  checkPracticeItem,
  describeStorageError,
  pauseUntimedSession,
  resumeSession,
  saveNote,
  submitSession,
  toggleBookmark,
  updateSessionItem,
} from '../store/repository.ts'
import { useSession } from '../hooks/useSession.ts'
import { useActiveTime } from '../hooks/useActiveTime.ts'
import { useDeadline } from '../hooks/useDeadline.ts'
import { useShortcuts } from '../hooks/useShortcuts.ts'
import { useWriter } from '../hooks/useWriter.ts'
import { toFeedbackView, toRedactedPrompt } from '../features/runner/view.ts'
import { Explanation } from '../features/runner/Explanation.tsx'
import { NoteEditor } from '../features/runner/NoteEditor.tsx'
import { RunnerShell } from '../app/RunnerShell.tsx'
import { QuestionBody } from '../components/QuestionBody.tsx'
import { OptionGroup } from '../components/OptionGroup.tsx'
import { Scratchpad, type Stroke } from '../components/Scratchpad.tsx'
import { Button } from '../components/Button.tsx'
import { Dialog } from '../components/Dialog.tsx'
import { Banner, EmptyState, LiveRegion } from '../components/Status.tsx'
import { useToast } from '../components/Toast.tsx'
import { formatClock, formatElapsed } from '../utils/dates.ts'
import { diffLabel } from '../utils/format.ts'

function PracticeScratchpad({
  open,
  snapKey,
  onClose,
  onSaveAsNote,
}: {
  open: boolean
  snapKey: string
  onClose: () => void
  onSaveAsNote?: (text: string) => Promise<void>
}) {
  const [strokeMap, setStrokeMap] = useState<Record<string, Stroke[]>>({})
  const [textScratchMap, setTextScratchMap] = useState<Record<string, string>>({})

  return (
    <Scratchpad
      open={open}
      onClose={onClose}
      strokes={strokeMap[snapKey] ?? []}
      onStrokesChange={next => setStrokeMap(m => ({ ...m, [snapKey]: next }))}
      textScratch={textScratchMap[snapKey] ?? ''}
      onTextChange={next => setTextScratchMap(m => ({ ...m, [snapKey]: next }))}
      onSaveAsNote={onSaveAsNote}
    />
  )
}

export default function Practice() {
  const { sessionId } = useParams()
  const navigate = useNavigate()
  const { push } = useToast()
  const { session: loadedSession, snapshots, loading, missingSnapshots, error } = useSession(sessionId)
  const settings = useSettings()
  const [session, setSession] = useState(loadedSession)
  const navLockRef = useRef(false)
  const cursorRef = useRef(0)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const [actionError, setActionError] = useState<string | null>(null)
  const [announce, setAnnounce] = useState('')
  const [explanationOpen, setExplanationOpen] = useState(false)
  const [scratchOpen, setScratchOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [endOpen, setEndOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const [ending, setEnding] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const closeNote = useCallback(() => setNoteOpen(false), [])
  const closeHelp = useCallback(() => setHelpOpen(false), [])
  const closeEnd = useCallback(() => setEndOpen(false), [])
  const closeScratch = useCallback(() => setScratchOpen(false), [])

  useEffect(() => {
    setSession(loadedSession)
    if (loadedSession?.status === 'paused' && loadedSession.deadlineAt === null) {
      resumeSession(loadedSession.id)
        .then(s => {
          if (s) setSession(s)
        })
        .catch(err => {
          setActionError(describeStorageError(err))
        })
    }
    if (loadedSession?.status === 'submitted') {
      navigate(`/results/${loadedSession.id}`, { replace: true })
    }
    if (loadedSession && (loadedSession.mode === 'mock' || loadedSession.mode === 'custom')) {
      navigate(`/exam/${loadedSession.id}`, { replace: true })
    }
  }, [loadedSession, navigate])

  // Keep focusMode synchronized when user exits fullscreen via browser Esc
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) setFocusMode(false)
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  // Allow Esc to close navOpen / scratchOpen even when keyboard shortcuts are disabled
  useEffect(() => {
    if (!navOpen && !scratchOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !noteOpen && !helpOpen && !endOpen) {
        if (scratchOpen) setScratchOpen(false)
        else if (navOpen) setNavOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [navOpen, scratchOpen, noteOpen, helpOpen, endOpen])

  const hasLease = useWriter(session?.id, Boolean(session && session.status !== 'submitted'))
  const cursor = session?.cursor ?? 0
  cursorRef.current = cursor
  const item = session?.items[cursor]
  const snapKey = item ? `${item.ref.id}:${item.ref.sha256}` : ''
  const snapshot = snapKey ? snapshots.get(snapKey) : undefined
  const isLocked = item ? item.checkedAt !== null : false

  const isBookmarked = useLiveQuery(
    async () => (item ? Boolean(await db.bookmarks.get(item.ref.id)) : false),
    [item?.ref.id],
    false,
  )
  const mistakeTag = useLiveQuery(
    async () => (item ? db.mistakeTags.get(item.ref.id) : undefined),
    [item?.ref.id],
  )

  const prompt = useMemo(() => (snapshot ? toRedactedPrompt(snapshot.row) : null), [snapshot])
  const feedback = useMemo(
    () => (snapshot && isLocked ? toFeedbackView(snapshot) : null),
    [snapshot, isLocked],
  )

  useEffect(() => {
    setExplanationOpen(false)
    setActionError(null)
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' })
    headingRef.current?.focus({ preventScroll: true })
  }, [cursor])

  const handleCheckpoint = useCallback(
    (totalMs: number) => {
      if (!session || !item || isLocked || !hasLease) return
      updateSessionItem(session.id, cursorRef.current, { activeMs: totalMs }).catch(() => {
        setSaveStatus('error')
      })
    },
    [session, item, isLocked, hasLease],
  )

  const activeTimerRunning = Boolean(
    session &&
      session.status === 'active' &&
      !isLocked &&
      hasLease &&
      !endOpen &&
      !noteOpen &&
      !helpOpen &&
      !navOpen &&
      !scratchOpen,
  )

  const { displayMs, getElapsed } = useActiveTime(
    `${session?.id}:${cursor}`,
    item?.activeMs ?? 0,
    activeTimerRunning,
    handleCheckpoint,
  )

  const handleExpire = useCallback(async () => {
    if (!session || ending) return
    if (!hasLease) {
      setActionError('This timed session ended, but another tab currently holds write access. Switch to that tab to finish submitting.')
      return
    }
    setEnding(true)
    setActionError(null)
    try {
      await submitSession(session.id, 'timeout')
      navigate(`/results/${session.id}`, { replace: true })
    } catch (err) {
      const msg = describeStorageError(err)
      setActionError(msg)
      setSaveStatus('error')
      push({ tone: 'danger', title: 'Could not submit expired session', description: msg })
    } finally {
      setEnding(false)
    }
  }, [session, ending, hasLease, navigate, push])

  const deadline = useDeadline(
    session?.deadlineAt ?? null,
    session?.lastSavedAt ?? 0,
    Boolean(session && session.status === 'active'),
    handleExpire,
    th => {
      const msg = th === 60 ? 'One minute remaining.' : 'Five minutes remaining.'
      setAnnounce(msg)
      push({ tone: 'warning', title: msg })
      if (session && hasLease) {
        updateSessionItem(session.id, cursorRef.current, {}, { alertFired: th }).catch(() => {})
      }
    },
    session?.alertsFired,
    settings.timerAlerts,
  )

  const handleSelectChoice = async (choice: Option) => {
    if (!session || !item || isLocked || !hasLease) return
    setSaveStatus('saving')
    setActionError(null)
    try {
      const next = await updateSessionItem(session.id, cursorRef.current, { choice, activeMs: getElapsed() })
      setSession(next)
      setSaveStatus('saved')
    } catch (err) {
      const msg = describeStorageError(err)
      setSaveStatus('error')
      setActionError(msg)
    }
  }

  const handleConfidence = async (confidence: Confidence) => {
    if (!session || !item || isLocked || !hasLease) return
    setSaveStatus('saving')
    setActionError(null)
    try {
      const nextVal = item.confidence === confidence ? null : confidence
      const next = await updateSessionItem(session.id, cursorRef.current, { confidence: nextVal, activeMs: getElapsed() })
      setSession(next)
      setSaveStatus('saved')
    } catch (err) {
      setSaveStatus('error')
      push({ tone: 'danger', title: 'Could not save confidence', description: describeStorageError(err) })
    }
  }

  const handleCheck = async () => {
    if (!session || !item || item.choice === null || isLocked || checking || !hasLease) return
    setChecking(true)
    setSaveStatus('saving')
    setActionError(null)
    try {
      const { session: next, attempt } = await checkPracticeItem(
        session.id,
        cursorRef.current,
        getElapsed(),
        item.choice,
        item.confidence,
      )
      setSession(next)
      setSaveStatus('saved')
      setExplanationOpen(true)
      setAnnounce(attempt.correct ? 'Correct answer.' : 'Incorrect answer. Explanation shown below.')
    } catch (err) {
      const msg = describeStorageError(err)
      setSaveStatus('error')
      setActionError(msg)
      setAnnounce(msg)
    } finally {
      setChecking(false)
    }
  }

  const goTo = async (nextIdx: number, viaSkip = false) => {
    if (!session || navLockRef.current || !hasLease) return
    const cur = cursorRef.current
    if (nextIdx < 0 || nextIdx >= session.items.length) {
      if (nextIdx >= session.items.length) {
        setAnnounce('Last question reached. Check your answer or press Finish session.')
      } else if (nextIdx < 0) {
        setAnnounce('Already at the first question.')
      }
      return
    }
    const curItem = session.items[cur]
    const leavingUncheckedDraft = Boolean(curItem && curItem.checkedAt === null && curItem.choice !== null && nextIdx > cur)
    navLockRef.current = true
    setSaveStatus('saving')
    setActionError(null)
    try {
      const next = await updateSessionItem(
        session.id,
        cur,
        curItem && curItem.checkedAt !== null ? {} : { activeMs: getElapsed() },
        { cursor: nextIdx },
      )
      cursorRef.current = next.cursor
      setSession(next)
      setSaveStatus('saved')
      setNavOpen(false)
      if (viaSkip || leavingUncheckedDraft) {
        const msg = leavingUncheckedDraft
          ? 'Moved ahead — unchecked selection saved as draft'
          : 'Question skipped — you can return anytime'
        setAnnounce(msg)
      }
    } catch (err) {
      const msg = describeStorageError(err)
      setSaveStatus('error')
      setActionError(msg)
      setAnnounce('Could not save progress. Please try again.')
      push({ tone: 'danger', title: 'Could not save progress', description: msg })
    } finally {
      navLockRef.current = false
    }
  }

  const handleBookmark = async () => {
    if (!item || !snapshot) return
    try {
      const nowOn = await toggleBookmark(item.ref, snapshot)
      const msg = nowOn ? 'Saved to bookmarks' : 'Removed from bookmarks'
      setAnnounce(msg)
      push({ tone: 'info', title: msg })
    } catch (err) {
      push({ tone: 'danger', title: 'Could not update bookmark', description: describeStorageError(err) })
    }
  }

  const handleMistakeTag = async (cat: MistakeCategory) => {
    if (!item) return
    try {
      if (mistakeTag?.category === cat) {
        await removeMistakeTag(item.ref.id)
        push({ tone: 'info', title: 'Mistake label cleared' })
      } else {
        await saveMistakeTag(item.ref.id, cat)
        push({ tone: 'success', title: `Tagged as ${MISTAKE_META[cat].label}` })
      }
    } catch (err) {
      push({ tone: 'danger', title: 'Could not save mistake tag', description: describeStorageError(err) })
    }
  }

  const handleExit = async () => {
    if (!session) return
    if (session.deadlineAt === null) {
      if (!hasLease) {
        navigate('/')
        return
      }
      try {
        await pauseUntimedSession(session.id, cursorRef.current, getElapsed())
        navigate('/')
      } catch (err) {
        const msg = describeStorageError(err)
        setActionError(msg)
        setSaveStatus('error')
        push({ tone: 'danger', title: 'Could not pause session', description: msg })
      }
    } else {
      setEndOpen(true)
    }
  }

  const handleEndSession = async () => {
    if (!session || ending) return
    if (!hasLease) {
      const msg = 'Another tab currently owns this active session. Close it before finishing here.'
      setActionError(msg)
      push({ tone: 'warning', title: 'Read-only in this tab', description: msg })
      return
    }
    setEnding(true)
    setActionError(null)
    try {
      const cur = cursorRef.current
      const curItem = session.items[cur]
      await updateSessionItem(session.id, cur, curItem && curItem.checkedAt !== null ? {} : { activeMs: getElapsed() })
      await submitSession(session.id, 'manual')
      navigate(`/results/${session.id}`, { replace: true })
    } catch (err) {
      const msg = describeStorageError(err)
      setActionError(msg)
      setSaveStatus('error')
      push({ tone: 'danger', title: 'Could not finish session', description: msg })
    } finally {
      setEnding(false)
    }
  }

  const handleSaveScratchAsNote = useMemo(() => {
    if (!isLocked || !snapshot || !item) return undefined
    const targetRef = item.ref
    const targetSnap = snapshot
    return async (text: string) => {
      try {
        await saveNote(targetRef, text, false, targetSnap)
        push({ tone: 'success', title: 'Scratchpad saved as note' })
      } catch (err) {
        push({ tone: 'danger', title: 'Could not save note', description: describeStorageError(err) })
      }
    }
  }, [isLocked, snapshot, item, push])

  useShortcuts({
    enabled: Boolean(settings.shortcuts && session && !endOpen && !noteOpen && !helpOpen && !scratchOpen && !navOpen),
    isEditable: !isLocked && hasLease,
    allowBookmark: true,
    allowExplanation: isLocked,
    onSelectOption: handleSelectChoice,
    onNext: () => {
      if (cursorRef.current >= (session?.items.length ?? 0) - 1) {
        setAnnounce('Last question reached. Check your answer or press Finish session.')
        return
      }
      void goTo(cursorRef.current + 1, !isLocked)
    },
    onPrev: () => {
      void goTo(cursorRef.current - 1)
    },
    onToggleBookmark: handleBookmark,
    onToggleExplanation: () => setExplanationOpen(o => !o),
    onEscape: () => {
      if (helpOpen) setHelpOpen(false)
      else if (noteOpen) setNoteOpen(false)
      else if (scratchOpen) setScratchOpen(false)
      else if (navOpen) setNavOpen(false)
      else if (endOpen) setEndOpen(false)
    },
  })

  if (loading) {
    return (
      <RunnerShell title="Loading session…">
        <div className="surface-card p-8 text-center text-sm text-[var(--muted)]" role="status" aria-busy="true">
          Loading saved question…
        </div>
      </RunnerShell>
    )
  }

  if (error || !session || !item || !prompt || missingSnapshots > 0) {
    return (
      <RunnerShell title="Session unavailable">
        <EmptyState
          headingAs="h1"
          title="This session is unavailable on this browser"
          description={error ?? 'Required question data was not found on this device.'}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/" className="btn-touch inline-flex items-center px-4 rounded-xl bg-[var(--action)] text-[var(--on-action)] text-sm font-semibold no-underline">
                Go Home
              </Link>
              <Link to="/settings" className="btn-touch inline-flex items-center px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-alt)] text-sm font-medium no-underline">
                Import backup
              </Link>
            </div>
          }
        />
      </RunnerShell>
    )
  }

  const uncheckedDrafts = session.items.filter(it => it.checkedAt === null && it.choice !== null).length
  const uncheckedBlanks = session.items.filter(it => it.checkedAt === null && it.choice === null).length
  const checkedCount = session.items.filter(it => it.checkedAt !== null).length
  const isWrongAfterCheck = isLocked && feedback !== null && item.choice !== feedback.correctIndex
  const isLast = cursor >= session.items.length - 1
  const urgentClock = session.deadlineAt !== null && deadline.remainingMs > 0 && deadline.remainingMs <= 300_000

  return (
    <RunnerShell
      title={prompt.topic}
      subtitle={`Question ${cursor + 1} of ${session.items.length} · ${checkedCount} checked`}
      saveStatus={saveStatus}
      progressPct={((cursor + 1) / Math.max(1, session.items.length)) * 100}
      headerRight={
        <>
          {session.deadlineAt !== null && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-lg border text-[13px] font-bold tabular-nums ${
                urgentClock
                  ? 'bg-[var(--danger-bg)] border-[var(--danger)] text-[var(--danger)]'
                  : 'border-[var(--line)] bg-[var(--surface-alt)] text-[var(--ink)]'
              }`}
            >
              <Clock size={14} aria-hidden="true" />
              <span>{formatClock(deadline.remainingMs)}</span>
              <span className="sr-only"> remaining</span>
            </span>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="hidden sm:inline-flex"
            onClick={() => {
              const next = !focusMode
              setFocusMode(next)
              if (next && document.documentElement.requestFullscreen) {
                document.documentElement.requestFullscreen().catch(() => {})
              } else if (!next && document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {})
              }
            }}
            aria-pressed={focusMode}
            aria-label={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
          >
            {focusMode ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
          </Button>
          {!focusMode && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setNavOpen(o => !o)}
              aria-expanded={navOpen}
              aria-label="Question navigator"
            >
              <Grid2x2 size={16} aria-hidden="true" />
              <span className="hidden lg:inline">Questions</span>
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="hidden lg:inline-flex"
            onClick={() => setHelpOpen(true)}
            aria-label="Keyboard shortcuts help"
          >
            <Keyboard size={16} aria-hidden="true" />
          </Button>
          <Button size="sm" variant="secondary" onClick={handleExit}>
            Exit
          </Button>
        </>
      }
    >
      <LiveRegion message={announce} assertive={urgentClock} />

      {/* Calm Reading Column (65–75ch) */}
      <div className="max-w-[70ch] mx-auto space-y-5 pb-28 sm:pb-32">
        {!hasLease && (
          <Banner tone="warning" title="Read-only in this tab">
            Another tab currently owns this active session. Close the other tab or wait a few seconds to continue.
          </Banner>
        )}

        {deadline.clockJumpWarning && (
          <Banner tone="warning" title="Clock adjustment detected">
            Your system clock moved backward. The session timer keeps the largest observed wall time as a floor.
          </Banner>
        )}

        {actionError && (
          <Banner tone="danger" title="Action could not be completed">
            {actionError}
          </Banner>
        )}

        {/* Collapsible Question Navigator */}
        {navOpen && (
          <div className="surface-card p-4 space-y-3 sheet-enter">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-[var(--muted)]">Jump to question</span>
              <button
                type="button"
                disabled={!hasLease}
                onClick={() => setEndOpen(true)}
                className="min-h-[44px] px-2 text-[13px] font-semibold text-[var(--danger)] hover:underline cursor-pointer bg-transparent border-0 disabled:opacity-50"
              >
                Finish session
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {session.items.map((it, idx) => {
                const isCur = idx === cursor
                const statusLabel = it.checkedAt !== null ? 'checked' : it.choice !== null ? 'draft saved' : 'unanswered'
                const cls = it.checkedAt !== null
                  ? 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success)]/45'
                  : it.choice !== null
                    ? 'bg-[var(--action-soft)] text-[var(--action)] border-[var(--action)]/40'
                    : 'bg-[var(--surface-alt)] text-[var(--muted)] border-[var(--line)]'
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!hasLease}
                    onClick={() => goTo(idx)}
                    aria-current={isCur ? 'step' : undefined}
                    aria-label={`Question ${idx + 1}, ${statusLabel}`}
                    className={`w-11 h-11 rounded-lg border text-[13px] font-bold tabular-nums cursor-pointer disabled:opacity-60 ${cls} ${
                      isCur ? 'ring-2 ring-[var(--action)] ring-offset-2 ring-offset-[var(--surface)]' : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Main Notebook Reading Sheet */}
        <article className="notebook-paper p-5 sm:p-7 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--line)] text-[13px] text-[var(--muted)]">
            <span className="font-medium break-words min-w-0">
              {diffLabel(prompt.difficulty)} · {prompt.subtopic}
            </span>
            <span className="tabular-nums font-medium shrink-0">
              {formatElapsed(displayMs)}
            </span>
          </div>

          <h2 ref={headingRef} tabIndex={-1} className="sr-only">
            Question {cursor + 1} of {session.items.length}
          </h2>

          <div className="space-y-5 leading-relaxed">
            <QuestionBody text={prompt.question} />
          </div>

          <OptionGroup
            name={`q-${cursor}`}
            options={prompt.options}
            selected={item.choice}
            disabled={isLocked || !hasLease}
            feedbackCorrectIndex={feedback?.correctIndex ?? null}
            onChange={handleSelectChoice}
          />

          {/* Verdict & Optional One-Tap Mistake Tag (in-place, no scroll jump) */}
          {isLocked && feedback && (
            <div className="space-y-3 pt-1">
              <div
                className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[14px] font-semibold ${
                  item.choice === feedback.correctIndex
                    ? 'bg-[var(--success-bg)] border-[var(--success)]/45 text-[var(--success)]'
                    : 'bg-[var(--danger-bg)] border-[var(--danger)]/45 text-[var(--danger)]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  {item.choice === feedback.correctIndex ? (
                    <>
                      <CheckCircle2 size={18} aria-hidden="true" />
                      <span>Correct</span>
                    </>
                  ) : (
                    <>
                      <XCircle size={18} aria-hidden="true" />
                      <span>Incorrect · Answer: {feedback.correctAnswer}</span>
                    </>
                  )}
                </span>
                <span className="text-[13px] font-medium tabular-nums">
                  {formatElapsed(item.activeMs)}
                </span>
              </div>

              {isWrongAfterCheck && (
                <div className="space-y-2 pt-1">
                  <div className="text-[13px] font-medium text-[var(--muted)]">
                    What happened? (optional)
                  </div>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Mistake category">
                    {MISTAKE_CATEGORIES.map(cat => {
                      const active = mistakeTag?.category === cat
                      return (
                        <button
                          key={cat}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleMistakeTag(cat)}
                          className={`px-3.5 py-2 min-h-[44px] rounded-xl border text-[13px] font-medium cursor-pointer transition-colors ${
                            active
                              ? 'border-[var(--action)] bg-[var(--action)] text-[var(--on-action)]'
                              : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-alt)]'
                          }`}
                        >
                          {MISTAKE_META[cat].short}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Source Explanation */}
          {isLocked && feedback && (
            <Explanation
              explanation={feedback.explanation}
              open={explanationOpen}
              onToggle={() => setExplanationOpen(o => !o)}
            />
          )}

          {/* Quiet Tools Row: Bookmark, Note, Scratchpad, Optional Confidence */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="sm" className="min-h-[44px]" variant={isBookmarked ? 'primary' : 'ghost'} onClick={handleBookmark} aria-pressed={isBookmarked}>
                <Bookmark size={15} fill={isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
                <span>{isBookmarked ? 'Saved' : 'Bookmark'}</span>
              </Button>
              <Button size="sm" className="min-h-[44px]" variant="ghost" onClick={() => setNoteOpen(true)}>
                <StickyNote size={15} aria-hidden="true" />
                <span>Note</span>
              </Button>
              <Button
                size="sm"
                className="min-h-[44px]"
                variant={scratchOpen ? 'secondary' : 'ghost'}
                aria-expanded={scratchOpen}
                onClick={() => setScratchOpen(o => !o)}
              >
                <Pencil size={15} aria-hidden="true" />
                <span>Scratchpad</span>
              </Button>
            </div>

            {!isLocked && (
              <div className="flex flex-wrap items-center gap-1.5 text-[13px]" role="group" aria-label="Confidence level">
                <span className="text-[var(--muted)] mr-1 hidden sm:inline">Confidence:</span>
                {(['low', 'medium', 'high'] as const).map(c => (
                  <button
                    key={c}
                    type="button"
                    disabled={!hasLease}
                    aria-pressed={item.confidence === c}
                    onClick={() => handleConfidence(c)}
                    className={`px-3 min-h-[44px] rounded-xl border text-[13px] font-medium capitalize cursor-pointer disabled:opacity-50 ${
                      item.confidence === c
                        ? 'bg-[var(--action-soft)] border-[var(--action)] text-[var(--action)]'
                        : 'bg-transparent border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>
        </article>

        <PracticeScratchpad
          open={scratchOpen}
          snapKey={snapKey}
          onClose={closeScratch}
          onSaveAsNote={handleSaveScratchAsNote}
        />
      </div>

      {/* Single Predictable Safe-Area-Aware Sticky Bottom Bar */}
      <div className="fixed bottom-0 inset-x-0 z-30 border-t border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-sm pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 px-3 sm:px-6">
        <div className="max-w-[70ch] mx-auto flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
          <Button
            variant="secondary"
            disabled={cursor === 0 || !hasLease}
            onClick={() => goTo(cursor - 1)}
            aria-label="Previous question"
            className="min-h-[44px] px-3 sm:px-4 shrink-0"
          >
            <ChevronLeft size={16} aria-hidden="true" />
            <span className="hidden sm:inline">Previous</span>
            {settings.shortcuts && <kbd className="kbd-pill hidden lg:inline-flex">P</kbd>}
          </Button>

          {settings.shortcuts && (
            <span className="text-[13px] text-[var(--muted)] hidden md:inline tabular-nums shrink-0">
              <kbd className="kbd-pill">1</kbd>–<kbd className="kbd-pill">4</kbd> select
              {isLocked ? (
                <>
                  {' '}· <kbd className="kbd-pill">E</kbd> explain
                </>
              ) : null}
            </span>
          )}

          {!isLocked ? (
            <div className="flex items-center gap-2 flex-1 sm:flex-none justify-end min-w-0">
              {!isLast ? (
                <Button
                  variant="ghost"
                  disabled={!hasLease}
                  className="min-h-[44px] px-2.5 sm:px-3 text-[var(--muted)] hover:text-[var(--ink)] shrink-0"
                  onClick={() => goTo(cursor + 1, true)}
                >
                  <span>Skip</span>
                  {settings.shortcuts && <kbd className="kbd-pill hidden lg:inline-flex">N</kbd>}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  disabled={!hasLease}
                  className="min-h-[44px] px-2.5 sm:px-3 text-[var(--muted)] hover:text-[var(--ink)] shrink-0"
                  onClick={() => setEndOpen(true)}
                >
                  <span>
                    Finish<span className="sr-only"> session</span>
                  </span>
                </Button>
              )}
              <Button
                variant="primary"
                className="brand-button border-0 min-h-[44px] flex-1 sm:flex-none px-4 sm:px-5 whitespace-nowrap"
                disabled={item.choice === null || !hasLease}
                loading={checking}
                onClick={handleCheck}
              >
                Check answer
              </Button>
            </div>
          ) : !isLast ? (
            <Button
              variant="primary"
              disabled={!hasLease}
              className="brand-button border-0 min-h-[44px] flex-1 sm:flex-none px-5"
              onClick={() => goTo(cursor + 1)}
            >
              <span>Next</span>
              {settings.shortcuts && <kbd className="kbd-pill hidden lg:inline-flex">N</kbd>}
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={!hasLease}
              className="brand-button border-0 min-h-[44px] flex-1 sm:flex-none px-5"
              onClick={() => setEndOpen(true)}
            >
              Finish session
            </Button>
          )}
        </div>
      </div>

      {/* Note Dialog */}
      <Dialog open={noteOpen} title="Note & local flag" onClose={closeNote}>
        <NoteEditor qRef={item.ref} snapshot={snapshot} onSaved={msg => setAnnounce(msg)} />
      </Dialog>

      {/* Keyboard Shortcuts Help */}
      <Dialog open={helpOpen} title="Keyboard shortcuts" description="Single-key shortcuts pause while typing notes, searching, or using the scratchpad." onClose={closeHelp}>
        <div className="space-y-3">
          {!settings.shortcuts && (
            <Banner tone="info" title="Keyboard shortcuts are turned off">
              Turn them back on anytime in{' '}
              <Link to="/settings" onClick={closeHelp} className="font-semibold text-[var(--action)] underline">
                Settings
              </Link>
              .
            </Banner>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
            {[
              ['1–4 / A–D', 'Select option 1 to 4'],
              ['N / P (incl. Shift)', 'Next / previous question'],
              ['Shift + B', 'Toggle bookmark anytime'],
              ['B (after check)', 'Toggle bookmark'],
              ['E (after check)', 'Toggle explanation'],
              ['Esc', 'Close open panel or dialog'],
            ].map(([k, desc]) => (
              <div key={k} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-alt)] border border-[var(--line)]">
                <kbd className="kbd-pill shrink-0">{k}</kbd>
                <span className="text-[13px] text-[var(--muted)] text-right">{desc}</span>
              </div>
            ))}
          </div>
        </div>
      </Dialog>

      {/* End Session Confirmation */}
      <Dialog
        open={endOpen}
        title="Finish practice session?"
        description="Unchecked selections will be graded and saved now."
        onClose={closeEnd}
        footer={
          <>
            <Button variant="secondary" onClick={closeEnd}>Keep practicing</Button>
            <Button variant="primary" loading={ending} disabled={!hasLease} onClick={handleEndSession}>
              Finish &amp; view results
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--muted)] m-0 tabular-nums">
          You have <strong className="text-[var(--ink)]">{uncheckedDrafts}</strong> unchecked selected {uncheckedDrafts === 1 ? 'draft' : 'drafts'} and{' '}
          <strong className="text-[var(--ink)]">{uncheckedBlanks}</strong> blank {uncheckedBlanks === 1 ? 'item' : 'items'}.
        </p>
      </Dialog>
    </RunnerShell>
  )
}
