import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Sparkles } from 'lucide-react'
import type { Manifest, Mode, Snapshot } from '../domain/models.ts'
import {
  findBroaderTopicQuestions,
  findSimilarQuestions,
  type SimilarSearchResult,
} from '../data/similar.ts'
import { createSession, getOpenSession } from '../store/repository.ts'
import { db } from '../store/db.ts'
import { Button } from './Button.tsx'
import { Dialog } from './Dialog.tsx'
import { useToast } from './Toast.tsx'
import { diffLabel } from '../utils/format.ts'

export function SimilarQuestionsButton({
  manifest,
  source,
  excludeIds,
  label = 'Practise similar questions',
  variant = 'secondary',
  size = 'sm',
}: {
  manifest: Manifest | null
  source: Snapshot
  excludeIds?: ReadonlySet<string>
  label?: string
  variant?: 'primary' | 'secondary' | 'ghost'
  size?: 'sm' | 'md'
}) {
  const navigate = useNavigate()
  const { push } = useToast()
  const busyRef = useRef(false)
  const [searching, setSearching] = useState(false)
  const [launching, setLaunching] = useState(false)
  const [modalResult, setModalResult] = useState<(SimilarSearchResult & { includesSeen?: boolean }) | null>(null)
  const [conflictSession, setConflictSession] = useState<{ id: string; mode: Mode } | null>(null)
  const [pendingSnaps, setPendingSnaps] = useState<{ snaps: Snapshot[]; label: string } | null>(null)

  const closeModal = useCallback(() => setModalResult(null), [])
  const closeConflict = useCallback(() => {
    setConflictSession(null)
    setPendingSnaps(null)
  }, [])

  const handleOpen = async () => {
    if (!manifest || busyRef.current) return
    busyRef.current = true
    setSearching(true)
    try {
      const attemptedRows = await db.attempts.where('ref.topicKey').equals(source.ref.topicKey).toArray()
      const attempted = new Set(attemptedRows.filter(a => a.correct !== null).map(a => a.ref.id))
      const mergedExclude = new Set<string>([...(excludeIds ?? []), ...attempted, source.ref.id])
      let res: SimilarSearchResult & { includesSeen?: boolean } = await findSimilarQuestions(manifest, source, mergedExclude, 3)
      if (res.scope === 'none' && attempted.size > 0) {
        const onlySelf = new Set<string>([...(excludeIds ?? []), source.ref.id])
        const retryRes = await findSimilarQuestions(manifest, source, onlySelf, 3)
        res = retryRes.scope === 'exact-subtopic' ? { ...retryRes, includesSeen: true } : retryRes
      }
      setModalResult(res)
    } catch (err) {
      push({
        tone: 'danger',
        title: 'Could not look up similar questions',
        description: err instanceof Error ? err.message : 'Please try again.',
      })
    } finally {
      setSearching(false)
      busyRef.current = false
    }
  }

  const startSessionCore = async (snaps: Snapshot[], sessLabel: string, replaceOpen: boolean) => {
    if (!manifest || snaps.length === 0) return
    const open = await getOpenSession()
    if (open && !replaceOpen) {
      setPendingSnaps({ snaps, label: sessLabel })
      setConflictSession({ id: open.id, mode: open.mode })
      return
    }
    const sess = await createSession({
      mode: 'practice',
      label: sessLabel,
      version: manifest.version,
      pools: [],
      shuffled: false,
      snapshots: snaps,
      durationMinutes: null,
      penaltyHundredths: 0,
      replaceExistingOpen: replaceOpen,
    })
    setModalResult(null)
    setConflictSession(null)
    setPendingSnaps(null)
    navigate(`/practice/${sess.id}`)
  }

  const startSessionWith = async (snaps: Snapshot[], sessLabel: string, replaceOpen: boolean) => {
    if (!manifest || snaps.length === 0 || busyRef.current) return
    busyRef.current = true
    setLaunching(true)
    try {
      await startSessionCore(snaps, sessLabel, replaceOpen)
    } catch (err) {
      push({
        tone: 'danger',
        title: 'Could not start session',
        description: err instanceof Error ? err.message : 'Please try again.',
      })
    } finally {
      setLaunching(false)
      busyRef.current = false
    }
  }

  const handleBroader = async () => {
    if (!manifest || !modalResult || busyRef.current) return
    busyRef.current = true
    setLaunching(true)
    try {
      const snaps = await findBroaderTopicQuestions(manifest, source, excludeIds ?? new Set(), 3)
      if (snaps.length === 0) {
        push({ tone: 'info', title: 'No other questions available at this difficulty.' })
        return
      }
      await startSessionCore(
        snaps,
        `${modalResult.topicName} · ${diffLabel(modalResult.difficulty)} (Broader topic)`,
        false,
      )
    } catch (err) {
      push({
        tone: 'danger',
        title: 'Could not load broader topic questions',
        description: err instanceof Error ? err.message : 'Please try again.',
      })
    } finally {
      setLaunching(false)
      busyRef.current = false
    }
  }

  const handleResumeConflict = async () => {
    if (!conflictSession) return
    const existing = await db.sessions.get(conflictSession.id).catch(() => undefined)
    const mode = existing?.mode ?? conflictSession.mode
    const route = mode === 'mock' || mode === 'custom'
      ? `/exam/${conflictSession.id}`
      : `/practice/${conflictSession.id}`
    closeConflict()
    setModalResult(null)
    navigate(route)
  }

  return (
    <>
      <Button
        size={size}
        variant={variant}
        loading={searching}
        disabled={!manifest}
        onClick={handleOpen}
      >
        <Sparkles size={15} aria-hidden="true" />
        <span>{label}</span>
      </Button>

      <Dialog
        open={modalResult !== null && conflictSession === null}
        title={modalResult?.scope === 'exact-subtopic' ? 'Practise similar questions' : 'No exact subtopic match'}
        description={
          modalResult
            ? `${modalResult.topicName} · ${modalResult.subtopic} · ${diffLabel(modalResult.difficulty)}`
            : undefined
        }
        onClose={closeModal}
        footer={
          modalResult?.scope === 'exact-subtopic' ? (
            <>
              <Button variant="secondary" onClick={closeModal}>Cancel</Button>
              <Button
                variant="primary"
                loading={launching}
                onClick={() =>
                  startSessionWith(
                    modalResult.snapshots,
                    `Similar · ${modalResult.subtopic} (${diffLabel(modalResult.difficulty)})`,
                    false,
                  )
                }
              >
                Start {modalResult.snapshots.length} similar <ArrowRight size={15} aria-hidden="true" />
              </Button>
            </>
          ) : modalResult ? (
            <>
              <Button variant="secondary" onClick={closeModal}>Cancel</Button>
              <Button
                variant="secondary"
                loading={launching}
                onClick={() => startSessionWith([source], `Retry · ${modalResult.subtopic}`, false)}
              >
                Retry original
              </Button>
              {modalResult.availableBroaderTopic > 0 && (
                <Button variant="primary" loading={launching} onClick={handleBroader}>
                  Practise broader topic ({Math.min(3, modalResult.availableBroaderTopic)})
                </Button>
              )}
            </>
          ) : null
        }
      >
        {modalResult?.scope === 'exact-subtopic' ? (
          <div className="space-y-2 text-sm text-[var(--muted)]">
            <p className="m-0">
              Found <strong className="text-[var(--ink)]">{modalResult.availableExact}</strong>{' '}
              {modalResult.includesSeen ? 'previously attempted' : 'fresh'} matching{' '}
              {modalResult.availableExact === 1 ? 'question' : 'questions'} in the exact same subtopic and difficulty (excluding the original).
            </p>
            <p className="m-0">
              This opens a separate <strong className="text-[var(--ink)]">{modalResult.snapshots.length}-question</strong> untimed practice session. Your previous results remain unchanged.
            </p>
          </div>
        ) : modalResult ? (
          <div className="space-y-2 text-sm text-[var(--muted)]">
            <p className="m-0">
              There are no other questions in <strong className="text-[var(--ink)]">{modalResult.subtopic}</strong> at {diffLabel(modalResult.difficulty)} difficulty.
            </p>
            <p className="m-0">
              You can retry the original question, or explicitly choose up to 3 questions from the broader{' '}
              <strong className="text-[var(--ink)]">{modalResult.topicName}</strong> topic ({modalResult.availableBroaderTopic} available).
            </p>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={conflictSession !== null}
        title="You already have an open session"
        description="Finish or resume your existing session before starting follow-up practice."
        onClose={closeConflict}
        footer={
          <>
            <Button variant="secondary" onClick={closeConflict}>
              Cancel
            </Button>
            <Button variant="secondary" onClick={() => void handleResumeConflict()}>
              Resume existing
            </Button>
            <Button
              variant="danger"
              loading={launching}
              onClick={() => pendingSnaps && startSessionWith(pendingSnaps.snaps, pendingSnaps.label, true)}
            >
              End & start new
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--muted)] m-0">
          Ending your active session saves and grades any selected drafts before opening the new set.
        </p>
      </Dialog>
    </>
  )
}
