import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Grid2x2,
  PenTool,
  ShieldAlert,
  Star,
  X,
} from 'lucide-react'
import type { Option, Section } from '../domain/models.ts'
import { useSettings } from '../hooks/useSettings.ts'
import { describeStorageError, submitSession, updateSessionItem } from '../store/repository.ts'
import { useSession } from '../hooks/useSession.ts'
import { useActiveTime } from '../hooks/useActiveTime.ts'
import { useDeadline } from '../hooks/useDeadline.ts'
import { useShortcuts } from '../hooks/useShortcuts.ts'
import { useWriter } from '../hooks/useWriter.ts'
import { toRedactedPrompt } from '../features/runner/view.ts'
import { Palette } from '../features/exam/Palette.tsx'
import { SubmitDialog } from '../features/exam/SubmitDialog.tsx'
import { RunnerShell } from '../app/RunnerShell.tsx'
import { QuestionBody } from '../components/QuestionBody.tsx'
import { OptionGroup } from '../components/OptionGroup.tsx'
import { Scratchpad, type Stroke } from '../components/Scratchpad.tsx'
import { Button } from '../components/Button.tsx'
import { Banner, EmptyState, LiveRegion } from '../components/Status.tsx'
import { formatClock } from '../utils/dates.ts'
import { diffLabel } from '../utils/format.ts'

function ExamScratchpad({
  open,
  snapKey,
  onClose,
}: {
  open: boolean
  snapKey: string
  onClose: () => void
}) {
  const [strokeMap, setStrokeMap] = useState<Record<string, Stroke[]>>({})
  const [textMap, setTextMap] = useState<Record<string, string>>({})

  return (
    <Scratchpad
      open={open}
      onClose={onClose}
      strokes={strokeMap[snapKey] ?? []}
      onStrokesChange={next => setStrokeMap(m => ({ ...m, [snapKey]: next }))}
      textScratch={textMap[snapKey] ?? ''}
      onTextChange={next => setTextMap(m => ({ ...m, [snapKey]: next }))}
    />
  )
}

export default function Exam() {
  const { sessionId } = useParams()
  const navigate = useNavigate()
  const { session: loadedSession, snapshots, loading, missingSnapshots, error } = useSession(sessionId)
  const settings = useSettings()
  const [session, setSession] = useState(loadedSession)
  const navLockRef = useRef(false)
  const cursorRef = useRef(0)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const [actionError, setActionError] = useState<string | null>(null)
  const [announce, setAnnounce] = useState('')
  const [tabWarnVisible, setTabWarnVisible] = useState(false)
  const [submitOpen, setSubmitOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false)
  const [scratchOpen, setScratchOpen] = useState(false)
  const lastSecIdxRef = useRef<Partial<Record<Section, number>>>({})
  const headingRef = useRef<HTMLHeadingElement>(null)
  const paletteTriggerRef = useRef<HTMLButtonElement>(null)
  const mobilePalettePanelRef = useRef<HTMLDivElement>(null)
  const mainContentRef = useRef<HTMLDivElement>(null)

  const closeScratch = useCallback(() => setScratchOpen(false), [])
  const closeSubmit = useCallback(() => setSubmitOpen(false), [])

  useEffect(() => {
    setSession(loadedSession)
    if (loadedSession?.status === 'submitted') {
      navigate(`/results/${loadedSession.id}`, { replace: true })
    }
    if (loadedSession && (loadedSession.mode === 'practice' || loadedSession.mode === 'revision')) {
      navigate(`/practice/${loadedSession.id}`, { replace: true })
    }
  }, [loadedSession, navigate])

  const hasLease = useWriter(session?.id, Boolean(session && session.status !== 'submitted'))

  // Partition indices strictly by section using redacted prompts only (no answer fields!)
  const { prompts, quantIndices, reasonIndices } = useMemo(() => {
    const pMap = new Map<string, ReturnType<typeof toRedactedPrompt>>()
    const qIdx: number[] = []
    const rIdx: number[] = []
    if (session) {
      session.items.forEach((it, idx) => {
        const key = `${it.ref.id}:${it.ref.sha256}`
        const snap = snapshots.get(key)
        if (!snap) return
        const p = toRedactedPrompt(snap.row)
        pMap.set(key, p)
        if (p.section === 'Quantitative Aptitude') qIdx.push(idx)
        else rIdx.push(idx)
      })
    }
    return { prompts: pMap, quantIndices: qIdx, reasonIndices: rIdx }
  }, [session, snapshots])

  const cursor = session?.cursor ?? 0
  cursorRef.current = cursor
  const item = session?.items[cursor]
  const snapKey = item ? `${item.ref.id}:${item.ref.sha256}` : ''
  const prompt = snapKey ? prompts.get(snapKey) : undefined
  const activeSection: Section = prompt?.section ?? 'Quantitative Aptitude'

  // Record last visited index per section without triggering scroll/focus jumps
  useEffect(() => {
    if (prompt) lastSecIdxRef.current[prompt.section] = cursor
  }, [cursor, prompt])

  // Scroll & focus ONLY when cursor actually changes (never on option click / mark / clear!)
  useEffect(() => {
    setActionError(null)
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' })
    headingRef.current?.focus({ preventScroll: true })
  }, [cursor])

  const handleCheckpoint = useCallback(
    (totalMs: number) => {
      if (!session || !hasLease || session.status === 'submitted') return
      updateSessionItem(session.id, cursorRef.current, { activeMs: totalMs }).catch(() => {
        setSaveStatus('error')
      })
    },
    [session, hasLease],
  )

  // Pass emitDisplayMs = false so Exam doesn't re-render 2x/sec
  const { getElapsed } = useActiveTime(
    `${session?.id}:${cursor}`,
    item?.activeMs ?? 0,
    Boolean(session && session.status === 'active' && hasLease && !submitOpen && !scratchOpen && !mobilePaletteOpen),
    handleCheckpoint,
    false,
  )

  // Track visible->hidden transitions once per event
  useEffect(() => {
    if (!session || session.status !== 'active') return
    const onVis = () => {
      if (document.hidden && hasLease) {
        updateSessionItem(session.id, cursorRef.current, { activeMs: getElapsed() }, { hiddenCountDelta: 1 })
          .then(next => {
            setSession(next)
            setTabWarnVisible(true)
          })
          .catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [session, hasLease, getElapsed])

  const handleExpire = useCallback(async () => {
    if (!session || submitting) return
    if (!hasLease) {
      setActionError('Time expired, but another tab currently owns this exam. Close the other tab or switch to it to submit.')
      return
    }
    setSubmitting(true)
    setSubmitOpen(false)
    setActionError(null)
    try {
      await submitSession(session.id, 'timeout')
      navigate(`/results/${session.id}`, { replace: true })
    } catch (err) {
      const msg = describeStorageError(err)
      setActionError(msg)
      setSaveStatus('error')
    } finally {
      setSubmitting(false)
    }
  }, [session, submitting, hasLease, navigate])

  const deadline = useDeadline(
    session?.deadlineAt ?? null,
    session?.lastSavedAt ?? 0,
    Boolean(session && session.status === 'active'),
    handleExpire,
    th => {
      setAnnounce(th === 60 ? 'One minute remaining.' : 'Five minutes remaining.')
      if (session && hasLease) {
        updateSessionItem(session.id, cursorRef.current, {}, { alertFired: th }).catch(() => {})
      }
    },
    session?.alertsFired,
    settings.timerAlerts,
  )

  const handleSelectChoice = async (choice: Option) => {
    if (!session || !item || !hasLease) return
    setSaveStatus('saving')
    setActionError(null)
    try {
      const next = await updateSessionItem(session.id, cursorRef.current, { choice, activeMs: getElapsed() })
      setSession(next)
      setSaveStatus('saved')
    } catch (err) {
      setSaveStatus('error')
      setActionError(describeStorageError(err))
    }
  }

  const handleClear = async () => {
    if (!session || !item || !hasLease) return
    setSaveStatus('saving')
    setActionError(null)
    try {
      const next = await updateSessionItem(session.id, cursorRef.current, { choice: null, activeMs: getElapsed() })
      setSession(next)
      setSaveStatus('saved')
      setAnnounce('Response cleared. Review flag kept.')
    } catch (err) {
      setSaveStatus('error')
      setActionError(describeStorageError(err))
    }
  }

  const handleToggleMark = async () => {
    if (!session || !item || !hasLease) return
    setSaveStatus('saving')
    setActionError(null)
    try {
      const next = await updateSessionItem(session.id, cursorRef.current, { marked: !item.marked, activeMs: getElapsed() })
      setSession(next)
      setSaveStatus('saved')
    } catch (err) {
      setSaveStatus('error')
      setActionError(describeStorageError(err))
    }
  }

  const goTo = async (idx: number) => {
    if (!session || navLockRef.current || !hasLease) return
    const cur = cursorRef.current
    if (idx < 0 || idx >= session.items.length) {
      if (idx >= session.items.length) {
        setAnnounce('Last question reached. Select Review & submit when ready.')
      }
      return
    }
    navLockRef.current = true
    setSaveStatus('saving')
    setActionError(null)
    try {
      const next = await updateSessionItem(session.id, cur, { activeMs: getElapsed() }, { cursor: idx })
      cursorRef.current = next.cursor
      setSession(next)
      setSaveStatus('saved')
      setMobilePaletteOpen(false)
    } catch (err) {
      setSaveStatus('error')
      const msg = describeStorageError(err)
      setActionError(msg)
      setAnnounce('Could not save your exam progress. Please try again.')
    } finally {
      navLockRef.current = false
    }
  }

  const handleMarkAndNext = async () => {
    if (!session || !item || !hasLease || navLockRef.current) return
    const cur = cursorRef.current
    navLockRef.current = true
    setSaveStatus('saving')
    setActionError(null)
    try {
      const nextIdx = cur < session.items.length - 1 ? cur + 1 : cur
      const next = await updateSessionItem(
        session.id,
        cur,
        { marked: true, activeMs: getElapsed() },
        { cursor: nextIdx },
      )
      cursorRef.current = next.cursor
      setSession(next)
      setSaveStatus('saved')
      if (cur === session.items.length - 1) setSubmitOpen(true)
    } catch (err) {
      setSaveStatus('error')
      setActionError(describeStorageError(err))
    } finally {
      navLockRef.current = false
    }
  }

  const handleSaveAndNext = () => {
    if (!session || !hasLease) return
    if (cursorRef.current < session.items.length - 1) void goTo(cursorRef.current + 1)
    else setSubmitOpen(true)
  }

  const jumpSection = (sec: Section) => {
    if (!hasLease) return
    const indices = sec === 'Quantitative Aptitude' ? quantIndices : reasonIndices
    if (indices.length === 0) return
    const remembered = lastSecIdxRef.current[sec]
    const target = remembered !== undefined && indices.includes(remembered) ? remembered : indices[0]!
    void goTo(target)
  }

  const handleConfirmSubmit = async () => {
    if (!session || submitting) return
    if (!hasLease) {
      setSubmitOpen(false)
      setActionError('Another tab currently owns this exam session. Close it before submitting here.')
      return
    }
    setSubmitting(true)
    setActionError(null)
    try {
      await updateSessionItem(session.id, cursorRef.current, { activeMs: getElapsed() }).catch(() => {})
      await submitSession(session.id, 'manual')
      navigate(`/results/${session.id}`, { replace: true })
    } catch (err) {
      const msg = describeStorageError(err)
      setActionError(msg)
      setSaveStatus('error')
      setSubmitOpen(false)
    } finally {
      setSubmitting(false)
    }
  }

  // Keep background inert while mobile palette dialog is open
  useEffect(() => {
    const el = mainContentRef.current
    if (!el) return
    ;(el as HTMLElement & { inert: boolean }).inert = mobilePaletteOpen
  }, [mobilePaletteOpen])

  // Accessible Escape handling for Scratchpad even when settings.shortcuts is false
  useEffect(() => {
    if (!scratchOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !mobilePaletteOpen && !submitOpen) {
        e.preventDefault()
        setScratchOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [scratchOpen, mobilePaletteOpen, submitOpen])

  // Accessible focus trap, background scroll lock, Escape, and focus restoration for mobile exam palette
  useEffect(() => {
    if (!mobilePaletteOpen) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const panel = mobilePalettePanelRef.current
    panel?.focus()
    setAnnounce('Question palette opened.')

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setMobilePaletteOpen(false)
        setAnnounce('Question palette closed.')
        return
      }
      if (e.key === 'Tab' && panel) {
        const focusables = panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )
        if (focusables.length === 0) return
        const first = focusables[0]!
        const last = focusables[focusables.length - 1]!
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKey)
      paletteTriggerRef.current?.focus?.()
    }
  }, [mobilePaletteOpen])

  useShortcuts({
    enabled: Boolean(settings.shortcuts && session && !submitOpen && !mobilePaletteOpen && !scratchOpen),
    isEditable: hasLease,
    allowBookmark: false,
    allowExplanation: false,
    onSelectOption: handleSelectChoice,
    onNext: () => {
      if (!session || !hasLease) return
      // Keyboard N NEVER opens submit confirmation silently — stop cleanly at last question
      if (cursorRef.current < session.items.length - 1) {
        void goTo(cursorRef.current + 1)
      } else {
        setAnnounce('Last question reached. Select Review & submit when ready.')
      }
    },
    onPrev: () => {
      if (!hasLease) return
      void goTo(cursorRef.current - 1)
    },
    onEscape: () => {
      if (mobilePaletteOpen) setMobilePaletteOpen(false)
      else if (scratchOpen) setScratchOpen(false)
      else if (submitOpen) setSubmitOpen(false)
    },
  })

  if (loading) {
    return (
      <RunnerShell title="Loading exam…">
        <div className="surface-card p-8 text-center text-sm text-[var(--muted)]" role="status" aria-busy="true">
          Opening sealed exam session…
        </div>
      </RunnerShell>
    )
  }

  if (error || !session || !item || !prompt || missingSnapshots > 0) {
    return (
      <RunnerShell title="Exam unavailable">
        <EmptyState
          headingAs="h1"
          title="This exam session is unavailable"
          description={error ?? 'Required question snapshots are missing from this browser.'}
          action={
            <Link to="/" className="btn-touch inline-flex items-center px-4 rounded-xl bg-[var(--action)] text-[var(--on-action)] text-sm font-semibold no-underline">
              Home
            </Link>
          }
        />
      </RunnerShell>
    )
  }

  const visibleIndices = activeSection === 'Quantitative Aptitude' ? quantIndices : reasonIndices
  const qAnswered = quantIndices.filter(i => session.items[i]?.choice !== null).length
  const rAnswered = reasonIndices.filter(i => session.items[i]?.choice !== null).length
  const totalAnswered = qAnswered + rAnswered
  const urgentClock = session.deadlineAt !== null && deadline.remainingMs > 0 && deadline.remainingMs <= 300_000
  const plannedTotalMs = session.deadlineAt !== null ? Math.max(60_000, session.deadlineAt - session.startedAt) : 0
  const elapsedExamMs = session.deadlineAt !== null ? Math.max(0, plannedTotalMs - deadline.remainingMs) : 0
  const expectedDone = plannedTotalMs > 0 ? (elapsedExamMs / plannedTotalMs) * session.items.length : 0
  const paceLabel =
    session.deadlineAt === null || elapsedExamMs < 30_000
      ? null
      : totalAnswered >= expectedDone + 1
        ? 'Ahead of pace'
        : totalAnswered <= expectedDone - 1.5
          ? 'Behind pace'
          : 'On pace'

  const availableSections: Section[] = [
    ...(quantIndices.length > 0 ? (['Quantitative Aptitude'] as const) : []),
    ...(reasonIndices.length > 0 ? (['Reasoning Aptitude'] as const) : []),
  ]
  const onSectionKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (availableSections.length < 2) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const nextIdx = e.key === 'ArrowRight' ? (idx + 1) % availableSections.length : (idx - 1 + availableSections.length) % availableSections.length
      jumpSection(availableSections[nextIdx]!)
    }
  }
  const activeTabId = activeSection === 'Quantitative Aptitude' ? 'tab-quant' : 'tab-reason'

  return (
    <RunnerShell
      title={session.label}
      subtitle={`Question ${cursor + 1} / ${session.items.length}`}
      saveStatus={saveStatus}
      progressPct={(totalAnswered / Math.max(1, session.items.length)) * 100}
      headerRight={
        <>
          <span
            className={`inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-xl border text-[13px] font-bold tabular-nums ${
              urgentClock
                ? 'bg-[var(--danger-bg)] border-[var(--danger)] text-[var(--danger)]'
                : 'bg-[var(--surface-alt)] border-[var(--line)] text-[var(--ink)]'
            }`}
          >
            <Clock size={14} aria-hidden="true" />
            <span>
              {formatClock(deadline.remainingMs)}
              <span className="hidden sm:inline"> left</span>
              <span className="sr-only sm:hidden"> remaining</span>
            </span>
          </span>
          {paceLabel && (
            <span className="hidden md:inline text-[12px] font-semibold text-[var(--muted)] px-1.5 whitespace-nowrap">
              {paceLabel}
            </span>
          )}
          <Button
            ref={paletteTriggerRef}
            size="sm"
            variant="secondary"
            className="xl:hidden min-h-[44px] min-w-[44px] px-2.5"
            aria-label="Question palette"
            aria-expanded={mobilePaletteOpen}
            aria-controls="mobile-exam-palette"
            onClick={() => setMobilePaletteOpen(o => !o)}
          >
            <Grid2x2 size={15} aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Palette</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            className="min-h-[44px] px-3"
            disabled={!hasLease}
            onClick={() => setSubmitOpen(true)}
          >
            Submit
          </Button>
        </>
      }
    >
      <LiveRegion message={announce} assertive={urgentClock} />

      <div ref={mainContentRef} className="space-y-4 pb-28 sm:pb-24">
        {/* Section Tabs */}
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Exam sections">
          {availableSections.map((sec, idx) => {
            const isQuant = sec === 'Quantitative Aptitude'
            const isSelected = activeSection === sec
            const count = isQuant ? `${qAnswered}/${quantIndices.length}` : `${rAnswered}/${reasonIndices.length}`
            return (
              <button
                key={sec}
                id={isQuant ? 'tab-quant' : 'tab-reason'}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls="exam-question-panel"
                tabIndex={isSelected ? 0 : -1}
                disabled={!hasLease}
                onClick={() => jumpSection(sec)}
                onKeyDown={e => onSectionKeyDown(e, idx)}
                className={`btn-touch px-4 rounded-xl border text-sm font-semibold tabular-nums cursor-pointer disabled:opacity-60 ${
                  isSelected
                    ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent'
                    : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--line)] hover:bg-[var(--surface-alt)]'
                }`}
              >
                {isQuant ? 'Quantitative' : 'Reasoning'} ({count})
              </button>
            )
          })}
        </div>

        {!hasLease && (
          <Banner tone="warning" title="Read-only in this tab">
            Another tab currently owns this active exam session. Controls and submission are paused here until the other tab closes.
          </Banner>
        )}

        {actionError && (
          <Banner tone="danger" title="Action could not be completed">
            {actionError}
          </Banner>
        )}

        {deadline.clockJumpWarning && (
          <Banner tone="warning" title="Clock adjustment detected">
            System clock moved backward. The exam timer keeps the largest observed wall time as a floor.
          </Banner>
        )}

        {tabWarnVisible && (
          <Banner
            tone="warning"
            title={`Tab visibility warning (${session.hiddenCount} recorded)`}
            action={<Button size="sm" variant="ghost" onClick={() => setTabWarnVisible(false)}>Dismiss</Button>}
          >
            Leaving the exam tab is logged locally for simulation awareness. No marks were deducted.
          </Banner>
        )}

        <div
          id="exam-question-panel"
          role="tabpanel"
          aria-labelledby={activeTabId}
          className="grid grid-cols-1 xl:grid-cols-[minmax(0,70ch)_310px] justify-center gap-6 items-start"
        >
          {/* Question Column */}
          <div className="space-y-4 min-w-0">
            <article className="notebook-paper p-5 sm:p-7 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--line)] text-[13px]">
                <div className="flex flex-wrap items-center gap-2 text-[var(--muted)]">
                  <span className="font-bold text-[var(--ink)] tabular-nums">Question {cursor + 1}</span>
                  <span>· {diffLabel(prompt.difficulty)}</span>
                  <span>· {prompt.topic}</span>
                </div>
                {item.marked && (
                  <span className="inline-flex items-center gap-1 text-[var(--review)] font-semibold">
                    <Star size={14} fill="currentColor" aria-hidden="true" /> Marked for review
                  </span>
                )}
              </div>

              <h2 ref={headingRef} tabIndex={-1} className="sr-only">
                Question {cursor + 1} of {session.items.length}
              </h2>

              <QuestionBody text={prompt.question} />

              <OptionGroup
                name={`exam-q-${cursor}`}
                options={prompt.options}
                selected={item.choice}
                disabled={!hasLease}
                onChange={handleSelectChoice}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" className="min-h-[44px]" variant="secondary" disabled={item.choice === null || !hasLease} onClick={handleClear}>
                    <Eraser size={15} aria-hidden="true" />
                    <span className="hidden sm:inline">Clear response</span>
                    <span className="sm:hidden">Clear</span>
                  </Button>
                  <Button
                    size="sm"
                    className="min-h-[44px]"
                    variant={item.marked ? 'primary' : 'secondary'}
                    disabled={!hasLease}
                    onClick={handleToggleMark}
                    aria-pressed={item.marked}
                  >
                    <Star size={15} fill={item.marked ? 'currentColor' : 'none'} aria-hidden="true" />
                    <span>{item.marked ? 'Unmark' : 'Mark for review'}</span>
                  </Button>
                </div>
                <Button
                  size="sm"
                  className="min-h-[44px]"
                  variant={scratchOpen ? 'primary' : 'secondary'}
                  aria-expanded={scratchOpen}
                  onClick={() => setScratchOpen(o => !o)}
                >
                  <PenTool size={15} aria-hidden="true" /> Scratchpad
                </Button>
              </div>
            </article>

            <ExamScratchpad open={scratchOpen} snapKey={snapKey} onClose={closeScratch} />
          </div>

          {/* Desktop Right Palette */}
          <aside className="hidden xl:block sticky top-20">
            <Palette
              items={session.items}
              cursor={cursor}
              visibleIndices={visibleIndices}
              onJump={goTo}
              title={activeSection === 'Quantitative Aptitude' ? 'Quantitative palette' : 'Reasoning palette'}
            />
            {session.hiddenCount > 0 && (
              <div className="mt-3 flex items-center gap-2 text-xs text-[var(--warning)] px-3 py-2 rounded-xl bg-[var(--warning-bg)]">
                <ShieldAlert size={14} aria-hidden="true" />
                <span>{session.hiddenCount} tab-switch warning(s)</span>
              </div>
            )}
          </aside>
        </div>

        {/* Safe-area-aware Sticky Bottom Bar */}
        <div className="fixed bottom-0 inset-x-0 z-30 border-t border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-sm pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 px-3 sm:px-6">
          <div className="max-w-[1200px] mx-auto flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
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
            <div className="flex items-center gap-2 flex-1 sm:flex-none justify-end min-w-0">
              <Button
                variant="secondary"
                disabled={!hasLease}
                onClick={handleMarkAndNext}
                className="min-h-[44px] px-3 sm:px-4 whitespace-nowrap"
              >
                <span className="hidden sm:inline">Mark &amp; next</span>
                <span className="sm:hidden">Mark</span>
              </Button>
              <Button
                variant="primary"
                disabled={!hasLease}
                onClick={handleSaveAndNext}
                className="brand-button border-0 min-h-[44px] px-3.5 sm:px-5 whitespace-nowrap"
              >
                {cursor < session.items.length - 1 ? (
                  <>
                    <span className="hidden sm:inline">Save &amp; next</span>
                    <span className="sm:hidden">Next</span>
                    {settings.shortcuts && <kbd className="kbd-pill hidden lg:inline-flex">N</kbd>}
                    <ChevronRight size={16} aria-hidden="true" />
                  </>
                ) : (
                  <span>Review &amp; submit</span>
                )}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Accessible Mobile Palette Dialog */}
      {mobilePaletteOpen && (
        <div
          className="xl:hidden fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] flex items-end"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setMobilePaletteOpen(false)
          }}
        >
          <div
            id="mobile-exam-palette"
            ref={mobilePalettePanelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Question palette"
            tabIndex={-1}
            className="sheet-enter w-full max-h-[82dvh] overflow-y-auto p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] bg-[var(--canvas)] rounded-t-3xl shadow-[var(--shadow-md)] space-y-3"
          >
            <div className="flex items-center justify-between gap-2 pb-1">
              <span className="text-sm font-bold text-[var(--ink)]">Question navigator</span>
              <button
                type="button"
                aria-label="Close question palette"
                onClick={() => setMobilePaletteOpen(false)}
                className="btn-touch inline-flex items-center justify-center rounded-xl hover:bg-[var(--surface-alt)] text-[var(--ink)] cursor-pointer"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <Palette
              items={session.items}
              cursor={cursor}
              visibleIndices={visibleIndices}
              onJump={goTo}
              title={activeSection === 'Quantitative Aptitude' ? 'Quantitative palette' : 'Reasoning palette'}
            />
          </div>
        </div>
      )}

      <SubmitDialog
        open={submitOpen}
        items={session.items}
        remainingMs={deadline.remainingMs}
        timed={session.deadlineAt !== null}
        submitting={submitting}
        onClose={closeSubmit}
        onConfirm={handleConfirmSubmit}
      />
    </RunnerShell>
  )
}
