import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Bookmark, ChevronLeft, ChevronRight, Flag } from 'lucide-react'
import type { AttemptRecord } from '../domain/models.ts'
import { MISTAKE_CATEGORIES, MISTAKE_META, type MistakeCategory } from '../domain/extended.ts'
import { db } from '../store/db.ts'
import { useSettings } from '../hooks/useSettings.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import { useShortcuts } from '../hooks/useShortcuts.ts'
import { describeStorageError, toggleBookmark } from '../store/repository.ts'
import { removeMistakeTag, saveMistakeTag } from '../store/profile.ts'
import { QuestionBody } from '../components/QuestionBody.tsx'
import { AnswerReview } from '../components/AnswerReview.tsx'
import { SimilarQuestionsButton } from '../components/SimilarQuestionsPanel.tsx'
import { Explanation } from '../features/runner/Explanation.tsx'
import { NoteEditor } from '../features/runner/NoteEditor.tsx'
import { Dialog } from '../components/Dialog.tsx'
import { Button } from '../components/Button.tsx'
import { EmptyState, SkeletonCard } from '../components/Status.tsx'
import { useToast } from '../components/Toast.tsx'
import { diffLabel } from '../utils/format.ts'
import { formatElapsed } from '../utils/dates.ts'

type ReviewFilter = 'all' | 'correct' | 'wrong' | 'blank' | 'bookmarked' | 'marked'
const VALID_FILTERS: readonly ReviewFilter[] = ['all', 'correct', 'wrong', 'blank', 'bookmarked', 'marked']

export default function Review() {
  const { sessionId, number } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { manifest } = useCatalog()
  const { push } = useToast()

  const rawFilter = params.get('filter')
  const filter: ReviewFilter = rawFilter && VALID_FILTERS.includes(rawFilter as ReviewFilter) ? (rawFilter as ReviewFilter) : 'all'
  const [explanationOpen, setExplanationOpen] = useState(true)
  const [noteOpen, setNoteOpen] = useState(false)
  const [savedResumePos, setSavedResumePos] = useState<number | null>(null)
  const resumeCheckedKeyRef = useRef<string | null>(null)

  const closeNote = useCallback(() => setNoteOpen(false), [])

  const session = useLiveQuery(
    async () => (sessionId ? db.sessions.get(sessionId) : undefined),
    [sessionId],
  )
  const settings = useSettings()
  const attempts = useLiveQuery(
    async () => (sessionId ? db.attempts.where('sessionId').equals(sessionId).sortBy('ordinal') : []),
    [sessionId],
    [],
  )
  const bookmarks = useLiveQuery(() => db.bookmarks.toArray(), [], [])
  const bookmarkedIds = useMemo(() => new Set(bookmarks.map(b => b.ref.id)), [bookmarks])
  const sessionItemIds = useMemo(
    () => new Set(session?.items.map(it => it.ref.id) ?? []),
    [session],
  )

  // Key attempts strictly by ordinal (never rely on positional index!)
  const attemptByOrdinal = useMemo(() => {
    const map = new Map<number, AttemptRecord>()
    for (const a of attempts) map.set(a.ordinal, a)
    return map
  }, [attempts])

  const filteredIndices = useMemo(() => {
    if (!session) return []
    return session.items
      .map((it, idx) => ({ it, idx, att: attemptByOrdinal.get(idx) }))
      .filter(({ it, att }) => {
        if (filter === 'correct') return att?.correct === true
        if (filter === 'wrong') return att?.correct === false
        if (filter === 'blank') return att?.correct === null || it.choice === null
        if (filter === 'bookmarked') return bookmarkedIds.has(it.ref.id)
        if (filter === 'marked') return it.marked
        return true
      })
      .map(x => x.idx)
  }, [session, attemptByOrdinal, filter, bookmarkedIds])

  const oneBased = Math.max(1, parseInt(number ?? '1', 10) || 1)
  const pos = Math.min(Math.max(0, oneBased - 1), Math.max(0, filteredIndices.length - 1))
  const globalIdx = filteredIndices[pos]
  const item = globalIdx !== undefined ? session?.items[globalIdx] : undefined
  const attempt = globalIdx !== undefined ? attemptByOrdinal.get(globalIdx) : undefined

  // Read saved resume position once per (session, filter) without overwriting it while banner is visible
  useEffect(() => {
    if (!sessionId || filteredIndices.length === 0) return
    const key = `ccpp:review:${sessionId}:${filter}`
    if (resumeCheckedKeyRef.current !== key) {
      resumeCheckedKeyRef.current = key
      try {
        const prevRaw = sessionStorage.getItem(key)
        const prevPos = prevRaw ? parseInt(prevRaw, 10) : NaN
        if (oneBased === 1 && Number.isFinite(prevPos) && prevPos > 1 && prevPos <= filteredIndices.length) {
          setSavedResumePos(prevPos)
          return
        }
      } catch {
        // ignore sessionStorage restrictions
      }
      setSavedResumePos(null)
    }
    if (oneBased > 1) {
      setSavedResumePos(null)
      try {
        sessionStorage.setItem(key, String(pos + 1))
      } catch {
        // ignore
      }
    }
  }, [sessionId, filter, pos, oneBased, filteredIndices.length])

  const dismissResumeBanner = () => {
    setSavedResumePos(null)
    if (!sessionId) return
    try {
      sessionStorage.setItem(`ccpp:review:${sessionId}:${filter}`, String(pos + 1))
    } catch {
      // ignore
    }
  }

  const snapshot = useLiveQuery(
    async () => (item ? db.snapshots.get([item.ref.id, item.ref.sha256]) : undefined),
    [item?.ref.id, item?.ref.sha256],
  )
  const isBookmarked = useLiveQuery(
    async () => (item ? Boolean(await db.bookmarks.get(item.ref.id)) : false),
    [item?.ref.id],
    false,
  )
  const mistakeTag = useLiveQuery(
    async () => (item ? db.mistakeTags.get(item.ref.id) : undefined),
    [item?.ref.id],
  )

  const handleToggleBookmark = async () => {
    if (!item || !snapshot) return
    try {
      const nowOn = await toggleBookmark(item.ref, snapshot)
      push({ tone: 'info', title: nowOn ? 'Saved to bookmarks' : 'Removed from bookmarks' })
    } catch (err) {
      push({ tone: 'danger', title: 'Could not update bookmark', description: describeStorageError(err) })
    }
  }

  useShortcuts({
    enabled: Boolean(settings.shortcuts) && !noteOpen && filteredIndices.length > 0,
    isEditable: false,
    allowBookmark: Boolean(item && snapshot),
    allowExplanation: true,
    onNext: () => {
      if (pos < filteredIndices.length - 1 && session) {
        navigate(`/review/${session.id}/${pos + 2}?filter=${filter}`)
        window.scrollTo({ top: 0, behavior: 'auto' })
      }
    },
    onPrev: () => {
      if (pos > 0 && session) {
        navigate(`/review/${session.id}/${pos}?filter=${filter}`)
        window.scrollTo({ top: 0, behavior: 'auto' })
      }
    },
    onToggleBookmark: () => {
      void handleToggleBookmark()
    },
    onToggleExplanation: () => setExplanationOpen(o => !o),
    onEscape: () => {
      if (noteOpen) setNoteOpen(false)
    },
  })

  const handleTag = async (cat: MistakeCategory) => {
    if (!item) return
    try {
      if (mistakeTag?.category === cat) {
        await removeMistakeTag(item.ref.id)
        push({ tone: 'info', title: 'Mistake label removed' })
      } else {
        await saveMistakeTag(item.ref.id, cat)
        push({ tone: 'success', title: `Tagged as ${MISTAKE_META[cat].label}` })
      }
    } catch (err) {
      push({ tone: 'danger', title: 'Could not save mistake tag', description: describeStorageError(err) })
    }
  }

  if (session === undefined) {
    return (
      <div className="max-w-[70ch] mx-auto" role="status" aria-busy="true" aria-label="Loading review">
        <SkeletonCard lines={5} />
      </div>
    )
  }
  if (!session || session.status !== 'submitted') {
    return (
      <EmptyState
        headingAs="h1"
        title="Review unavailable"
        description="Only submitted sessions can be reviewed."
        action={<Link to="/" className="btn-touch inline-flex items-center px-4 rounded-xl bg-[var(--action)] text-[var(--on-action)] text-sm font-semibold no-underline">Home</Link>}
      />
    )
  }

  return (
    <div className="max-w-[70ch] mx-auto space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <Link
            to={`/results/${session.id}`}
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--muted)] hover:text-[var(--ink)] no-underline min-h-[44px]"
          >
            <ArrowLeft size={16} aria-hidden="true" /> Results
          </Link>
          <select
            aria-label="Filter review items"
            value={filter}
            onChange={e => {
              navigate(`/review/${session.id}/1?filter=${e.target.value}`, { replace: true })
            }}
            className="min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[14px] text-[var(--ink)]"
          >
            <option value="all">All questions</option>
            <option value="correct">Correct only</option>
            <option value="wrong">Incorrect only</option>
            <option value="blank">Unattempted only</option>
            <option value="bookmarked">Bookmarked only</option>
            <option value="marked">Marked for review</option>
          </select>
        </div>
        <span className="text-[13px] font-semibold text-[var(--muted)] tabular-nums">
          {filteredIndices.length === 0 ? '0 items' : `${pos + 1} of ${filteredIndices.length} (Q${(globalIdx ?? 0) + 1})`}
        </span>
      </div>

      <h1 className="text-lg sm:text-xl font-bold text-[var(--ink)] m-0 break-words">
        Review · {session.label}
      </h1>

      {savedResumePos !== null && savedResumePos > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--action-soft)] text-[13px] text-[var(--ink)]">
          <span>You last viewed item {savedResumePos} in this filter.</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                const target = savedResumePos
                setSavedResumePos(null)
                navigate(`/review/${session.id}/${target}?filter=${filter}`)
              }}
              className="min-h-[44px] px-1 font-semibold text-[var(--action)] hover:underline cursor-pointer bg-transparent border-0"
            >
              Jump to #{savedResumePos}
            </button>
            <button
              type="button"
              onClick={dismissResumeBanner}
              className="min-h-[44px] px-1 font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer bg-transparent border-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {filteredIndices.length === 0 ? (
        <EmptyState
          title={`No ${filter} questions in this session`}
          description="Switch the filter back to All questions to inspect every item."
          action={<Button onClick={() => navigate(`/review/${session.id}/1?filter=all`)}>Show all questions</Button>}
        />
      ) : snapshot && item && attempt ? (
        <div className="space-y-5">
          <article className="notebook-paper p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--muted)]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-[var(--ink)]">{snapshot.row.topic}</span>
                <span>· {diffLabel(snapshot.row.difficulty)}</span>
                <span>· {snapshot.row.subtopic}</span>
                {attempt.flag && (
                  <span className="font-medium text-[var(--ink)]">· {attempt.flag}</span>
                )}
              </div>
              <span className="tabular-nums font-medium">
                {formatElapsed(attempt.activeMs)} / {formatElapsed(attempt.targetMs)}
              </span>
            </div>

            <QuestionBody text={snapshot.row.question} />

            <AnswerReview
              options={snapshot.row.options}
              chosen={attempt.choice}
              correctIndex={snapshot.row.answerIndex}
            />

            {attempt.correct === false && (
              <div className="space-y-3 pt-2 border-t border-[var(--line)]">
                <div className="space-y-2">
                  <div className="text-[13px] font-medium text-[var(--muted)]">What happened? (optional)</div>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Mistake category">
                    {MISTAKE_CATEGORIES.map(cat => (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={mistakeTag?.category === cat}
                        onClick={() => handleTag(cat)}
                        className={`px-3.5 py-2 min-h-[44px] rounded-xl border text-[13px] font-medium cursor-pointer ${
                          mistakeTag?.category === cat
                            ? 'border-[var(--action)] bg-[var(--action)] text-[var(--on-action)]'
                            : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-alt)]'
                        }`}
                      >
                        {MISTAKE_META[cat].short}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <SimilarQuestionsButton
                    manifest={manifest}
                    source={snapshot}
                    excludeIds={sessionItemIds}
                    label="Practise similar questions"
                    variant="primary"
                    size="sm"
                  />
                </div>
              </div>
            )}

            <Explanation
              explanation={snapshot.row.explanation}
              open={explanationOpen}
              onToggle={() => setExplanationOpen(o => !o)}
            />

            <div className="flex flex-wrap gap-2 pt-3 border-t border-[var(--line)]">
              <Button
                size="sm"
                className="min-h-[44px]"
                variant={isBookmarked ? 'primary' : 'ghost'}
                aria-pressed={isBookmarked}
                onClick={handleToggleBookmark}
              >
                <Bookmark size={15} fill={isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
                {isBookmarked ? 'Saved' : 'Bookmark'}
              </Button>
              <Button size="sm" className="min-h-[44px]" variant="ghost" onClick={() => setNoteOpen(true)}>
                <Flag size={15} aria-hidden="true" /> Add / edit note
              </Button>
            </div>
          </article>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--line)]">
            <Button
              variant="secondary"
              className="min-h-[44px]"
              disabled={pos === 0}
              onClick={() => {
                navigate(`/review/${session.id}/${pos}?filter=${filter}`)
                window.scrollTo({ top: 0, behavior: 'auto' })
              }}
            >
              <ChevronLeft size={16} aria-hidden="true" />
              <span>Previous</span>
              {settings.shortcuts && <kbd className="kbd-pill hidden lg:inline-flex">P</kbd>}
            </Button>
            <Button
              variant="primary"
              className="min-h-[44px]"
              disabled={pos >= filteredIndices.length - 1}
              onClick={() => {
                navigate(`/review/${session.id}/${pos + 2}?filter=${filter}`)
                window.scrollTo({ top: 0, behavior: 'auto' })
              }}
            >
              <span>Next</span>
              {settings.shortcuts && <kbd className="kbd-pill hidden lg:inline-flex">N</kbd>}
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>

          <Dialog open={noteOpen} title="Question note" onClose={closeNote}>
            <NoteEditor qRef={item.ref} snapshot={snapshot} />
          </Dialog>
        </div>
      ) : (
        <SkeletonCard lines={4} />
      )}
    </div>
  )
}
