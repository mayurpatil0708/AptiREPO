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

  const [strokeMap, setStrokeMap] = useState<Record<string, Stroke[]>>({})
  const [textScratchMap, setTextScratchMap] = useState<Record<string, string>>({})

  useEffect(() => {
    setSession(loadedSession)
    if (loadedSession?.status === 'paused' && loadedSession.deadlineAt === null) {
      resumeSession(loadedSession.id).then(s => {
        if (s) setSession(s)
      })
    }
    if (loadedSession?.status === 'submitted') {
      navigate(`/results/${loadedSession.id}`, { replace: true })
    }
    if (loadedSession && (loadedSession.mode === 'mock' || loadedSession.mode === 'custom')) {
      navigate(`/exam/${loadedSession.id}`, { replace: true })
    }
  }, [loadedSession, navigate])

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
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' })
    headingRef.current?.focus({ preventScroll: true })
  }, [cursor])

  const handleCheckpoint = useCallback(
    (totalMs: number) => {
      if (!session || !item || isLocked || !hasLease) return
      updateSessionItem(session.id, cursor, { activeMs: totalMs }).catch(() => {})
    },
    [session, item, isLocked, cursor, hasLease],
  )

  const { displayMs, getElapsed } = useActiveTime(
    `${session?.id}:${cursor}`,
    item?.activeMs ?? 0,
    Boolean(session && session.status === 'active' && !isLocked && hasLease && !endOpen),
    handleCheckpoint,
  )

  const handleExpire = useCallback(async () => {
    if (!session) return
    setEnding(true)
    try {
      await submitSession(session.id, 'timeout')
      navigate(`/results/${session.id}`, { replace: true })
    } finally {
      setEnding(false)
    }
  }, [session, navigate])

  const deadline = useDeadline(
    session?.deadlineAt ?? null,
    session?.lastSavedAt ?? 0,
    Boolean(session && session.status === 'active'),
    handleExpire,
    th => {
      const msg = th === 60 ? 'One minute remaining.' : 'Five minutes remaining.'
      setAnnounce(msg)
      push({ tone: 'warning', title: msg })
      if (session) updateSessionItem(session.id, cursor, {}, { alertFired: th }).catch(() => {})
    },
    session?.alertsFired,
    settings.timerAlerts,
  )

  const handleSelectChoice = async (choice: Option) => {
    if (!session || !item || isLocked || !hasLease) return
    setSaveStatus('saving')
    try {
      const next = await updateSessionItem(session.id, cursor, { choice, activeMs: getElapsed() })
      setSession(next)
      setSaveStatus('saved')
    } catch {
      setSaveStatus('error')
    }
  }

  const handleConfidence = async (confidence: Confidence) => {
    if (!session || !item || isLocked || !hasLease) return
    setSaveStatus('saving')
    try {
      const nextVal = item.confidence === confidence ? null : confidence
      const next = await updateSessionItem(session.id, cursor, { confidence: nextVal, activeMs: getElapsed() })
      setSession(next)
      setSaveStatus('saved')
    } catch {
      setSaveStatus('error')
    }
  }

  const handleCheck = async () => {
    if (!session || !item || item.choice === null || isLocked || checking || !hasLease) return
    setChecking(true)
    setSaveStatus('saving')
    try {
      const { session: next, attempt } = await checkPracticeItem(
        session.id,
        cursor,
        getElapsed(),
        item.choice,
        item.confidence,
      )
      setSession(next)
      setSaveStatus('saved')
      setExplanationOpen(true)
      setAnnounce(attempt.correct ? 'Correct answer.' : 'Incorrect answer. Explanation shown below.')
    } catch (err) {
      setSaveStatus('error')
      setAnnounce(err instanceof Error ? err.message : 'Check failed.')
    } finally {
      setChecking(false)
    }
  }

  const goTo = async (nextIdx: number, viaSkip = false) => {
    if (!session || navLockRef.current) return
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
    } catch {
      setSaveStatus('error')
      setAnnounce('Could not save progress. Please try again.')
      push({ tone: 'danger', title: 'Could not save progress', description: 'Please try navigating again.' })
    } finally {
      navLockRef.current = false
    }
  }

  const handleBookmark = async () => {
    if (!item || !snapshot) return
    const nowOn = await toggleBookmark(item.ref, snapshot)
    const msg = nowOn ? 'Saved to bookmarks' : 'Removed from bookmarks'
    setAnnounce(msg)
    push({ tone: 'info', title: msg })
  }

  const handleMistakeTag = async (cat: MistakeCategory) => {
    if (!item) return
    if (mistakeTag?.category === cat) {
      await removeMistakeTag(item.ref.id)
      push({ tone: 'info', title: 'Mistake label cleared' })
    } else {
      await saveMistakeTag(item.ref.id, cat)
      push({ tone: 'success', title: `Tagged as ${MISTAKE_META[cat].label}` })
    }
  }

  const handleExit = async () => {
    if (!session) return
    if (session.deadlineAt === null) {
      await pauseUntimedSession(session.id, cursor, getElapsed())
      navigate('/')
    } else {
      setEndOpen(true)
    }
  }

  const handleEndSession = async () => {
    if (!session) return
    setEnding(true)
    try {
      await updateSessionItem(session.id, cursor, isLocked ? {} : { activeMs: getElapsed() })
      await submitSession(session.id, 'manual')
      navigate(`/results/${session.id}`, { replace: true })
    } finally {
      setEnding(false)
    }
  }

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
        <div className="surface-card p-8 text-center text-sm text-[var(--muted)]">
          Loading saved question…
        </div>
      </RunnerShell>
    )
  }

  if (error || !session || !item || !prompt || missingSnapshots > 0) {
    return (
      <RunnerShell title="Session unavailable">
        <EmptyState
          title="This session is unavailable on this browser"
          description={error ?? 'Required question data was not found on this device.'}
          action={
            <div className="flex gap-2">
              <Link to="/" className="btn-touch inline-flex items-center px-4 rounded-xl bg-[var(--action)] text-[var(--on-action)] text-sm font-semibold no-underline">
                Go Home
              </Link>
              <Link to="/settings" className="btn-touch inline-flex items-center px-4 rounded-xl border border-[var(--line)] text-sm font-medium no-underline">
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

  return (
    <RunnerShell
      title={prompt.topic}
      subtitle={`Question ${cursor + 1} of ${session.items.length} · ${checkedCount} checked`}
      saveStatus={saveStatus}
      progressPct={((cursor + 1) / session.items.length) * 100}
      headerRight={
        <>
          {session.deadlineAt !== null && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] text-[13px] font-bold tabular-nums">
              <Clock size={14} aria-hidden="true" />
              {formatClock(deadline.remainingMs)}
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
      <LiveRegion message={announce} />

      {/* Calm Reading Column (65–75ch) */}
      <div className="max-w-[70ch] mx-auto space-y-5 pb-36">
        {!hasLease && (
          <Banner tone="warning" title="Read-only in this tab">
            Another tab currently owns this active session. Close the other tab or wait a few seconds to continue.
          </Banner>
        )}

        {/* Collapsible Question Navigator */}
        {navOpen && (
          <div className="surface-card p-4 space-y-2.5 sheet-enter">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[var(--muted)]">Jump to question</span>
              <button
                type="button"
                onClick={() => setEndOpen(true)}
                className="text-[13px] font-semibold text-[var(--danger)] hover:underline cursor-pointer bg-transparent border-0 p-0"
              >
                Finish session
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {session.items.map((it, idx) => {
                const isCur = idx === cursor
                const cls = it.checkedAt !== null
                  ? 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success)]/45'
                  : it.choice !== null
                    ? 'bg-[var(--action-soft)] text-[var(--action)] border-[var(--action)]/40'
                    : 'bg-[var(--surface-alt)] text-[var(--muted)] border-[var(--line)]'
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => goTo(idx)}
                    aria-current={isCur ? 'step' : undefined}
                    className={`w-10 h-10 rounded-lg border text-[13px] font-bold tabular-nums cursor-pointer ${cls} ${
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
        <article className="space-y-5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)] text-[13px] text-[var(--muted)]">
            <span className="truncate font-medium">
              {diffLabel(prompt.difficulty)} · {prompt.subtopic}
            </span>
            <span className="tabular-nums font-medium shrink-0">
              {formatElapsed(displayMs)}
            </span>
          </div>

          <h2 ref={headingRef} tabIndex={-1} className="sr-only">
            Question {cursor + 1} of {session.items.length}
          </h2>

          <QuestionBody text={prompt.question} />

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
                  <div className="flex flex-wrap gap-1.5">
                    {MISTAKE_CATEGORIES.map(cat => {
                      const active = mistakeTag?.category === cat
                      return (
                        <button
                          key={cat}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleMistakeTag(cat)}
                          className={`px-3 py-1.5 min-h-[38px] rounded-lg border text-[13px] font-medium cursor-pointer transition-colors ${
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
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant={isBookmarked ? 'primary' : 'ghost'} onClick={handleBookmark} aria-pressed={isBookmarked}>
                <Bookmark size={15} fill={isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
                <span>{isBookmarked ? 'Saved' : 'Bookmark'}</span>
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setNoteOpen(true)}>
                <StickyNote size={15} aria-hidden="true" />
                <span>Note</span>
              </Button>
              <Button size="sm" variant={scratchOpen ? 'secondary' : 'ghost'} onClick={() => setScratchOpen(o => !o)}>
                <Pencil size={15} aria-hidden="true" />
                <span>Scratchpad</span>
              </Button>
            </div>

            {!isLocked && (
              <div className="flex items-center gap-1 text-[13px]">
                <span className="text-[var(--muted)] mr-1 hidden sm:inline">Confidence:</span>
                {(['low', 'medium', 'high'] as const).map(c => (
                  <button
                    key={c}
                    type="button"
                    disabled={!hasLease}
                    aria-pressed={item.confidence === c}
                    onClick={() => handleConfidence(c)}
                    className={`px-2.5 min-h-[36px] rounded-lg border text-[12px] font-medium capitalize cursor-pointer disabled:opacity-50 ${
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

        <Scratchpad
          open={scratchOpen}
          onClose={() => setScratchOpen(false)}
          strokes={strokeMap[snapKey] ?? []}
          onStrokesChange={next => setStrokeMap(m => ({ ...m, [snapKey]: next }))}
          textScratch={textScratchMap[snapKey] ?? ''}
          onTextChange={next => setTextScratchMap(m => ({ ...m, [snapKey]: next }))}
          onSaveAsNote={
            isLocked && snapshot
              ? async text => {
                  await saveNote(item.ref, text, false, snapshot)
                  push({ tone: 'success', title: 'Scratchpad saved as note' })
                }
              : undefined
          }
        />
      </div>

      {/* Single Predictable Safe-Area-Aware Sticky Bottom Bar */}
      <div className="fixed bottom-0 inset-x-0 z-30 border-t border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-sm pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 px-3.5 sm:px-6">
        <div className="max-w-[70ch] mx-auto flex items-center justify-between gap-2">
          <Button variant="secondary" disabled={cursor === 0} onClick={() => goTo(cursor - 1)} className="min-h-[46px] px-3 sm:px-4">
            <ChevronLeft size={16} aria-hidden="true" />
            <span className="hidden sm:inline">Previous</span>
            {settings.shortcuts && <kbd className="kbd-pill hidden lg:inline-flex">P</kbd>}
          </Button>

          {settings.shortcuts && (
            <span className="text-[13px] text-[var(--muted)] hidden md:inline tabular-nums">
              <kbd className="kbd-pill">1</kbd>–<kbd className="kbd-pill">4</kbd> select · <kbd className="kbd-pill">E</kbd> explain
            </span>
          )}

          {!isLocked ? (
            <div className="flex items-center gap-2 flex-1 sm:flex-none justify-end">
              {!isLast ? (
                <Button
                  variant="ghost"
                  className="min-h-[46px] px-3 text-[var(--muted)] hover:text-[var(--ink)]"
                  onClick={() => goTo(cursor + 1, true)}
                >
                  <span>Skip</span>
                  {settings.shortcuts && <kbd className="kbd-pill hidden lg:inline-flex">N</kbd>}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  className="min-h-[46px] px-3 text-[var(--muted)] hover:text-[var(--ink)]"
                  onClick={() => setEndOpen(true)}
                >
                  Finish session
                </Button>
              )}
              <Button
                variant="primary"
                className="brand-button border-0 min-h-[46px] flex-1 sm:flex-none px-5"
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
              className="brand-button border-0 min-h-[46px] flex-1 sm:flex-none px-5"
              onClick={() => goTo(cursor + 1)}
            >
              <span>Next</span>
              {settings.shortcuts && <kbd className="kbd-pill !bg-white/20 !text-inherit !border-white/30 hidden lg:inline-flex">N</kbd>}
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          ) : (
            <Button
              variant="primary"
              className="brand-button border-0 min-h-[46px] flex-1 sm:flex-none px-5"
              onClick={() => setEndOpen(true)}
            >
              Finish session
            </Button>
          )}
        </div>
      </div>

      {/* Note Dialog */}
      <Dialog open={noteOpen} title="Note & local flag" onClose={() => setNoteOpen(false)}>
        <NoteEditor qRef={item.ref} snapshot={snapshot} onSaved={msg => setAnnounce(msg)} />
      </Dialog>

      {/* Keyboard Shortcuts Help */}
      <Dialog open={helpOpen} title="Keyboard shortcuts" description="Single-key shortcuts pause while typing notes, searching, or using the scratchpad." onClose={() => setHelpOpen(false)}>
        <div className="space-y-3">
          {!settings.shortcuts && (
            <Banner tone="info" title="Keyboard shortcuts are turned off">
              Turn them back on anytime in{' '}
              <Link to="/settings" onClick={() => setHelpOpen(false)} className="font-semibold text-[var(--action)] underline">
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
                <kbd className="kbd-pill">{k}</kbd>
                <span className="text-[13px] text-[var(--muted)]">{desc}</span>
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
        onClose={() => setEndOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEndOpen(false)}>Keep practicing</Button>
            <Button variant="primary" loading={ending} onClick={handleEndSession}>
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
