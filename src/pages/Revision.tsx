import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bookmark, BookOpenCheck, Flag, Play, Search, Trash2 } from 'lucide-react'
import type { WrongQueueItem } from '../domain/models.ts'
import { MISTAKE_CATEGORIES, MISTAKE_META, type MistakeCategory } from '../domain/extended.ts'
import { db } from '../store/db.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import {
  createSession,
  removeWrongQueueItem,
  restoreWrongQueueItem,
  toggleBookmark,
} from '../store/repository.ts'
import { removeMistakeTag, saveMistakeTag } from '../store/profile.ts'
import { partitionQueue } from '../features/revision/selectors.ts'
import { QuestionBody } from '../components/QuestionBody.tsx'
import { Button } from '../components/Button.tsx'
import { Banner, EmptyState } from '../components/Status.tsx'
import { formatDueLabel, formatShortDate } from '../utils/dates.ts'
import { diffLabel } from '../utils/format.ts'

type RevTab = 'due' | 'notebook' | 'bookmarks' | 'notes' | 'search'

function explainNextReview(dueAt: number): string {
  const diffMs = Math.max(0, dueAt - Date.now())
  const mins = Math.round(diffMs / 60_000)
  if (mins < 60) return `Scheduled in ${Math.max(1, mins)} min for a quick check while it is still fresh.`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `Scheduled in about ${hours}h to reinforce recall today.`
  const days = Math.round(hours / 24)
  return `Next review in ${days} ${days === 1 ? 'day' : 'days'} (${formatDueLabel(dueAt)}) to lock it in before you forget.`
}

export default function Revision() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { manifest } = useCatalog()
  const tab = (params.get('tab') ?? 'due') as RevTab
  const initialCat = params.get('cat')
  const validInitialCat: MistakeCategory | 'all' | 'untagged' =
    initialCat === 'untagged' || (initialCat && MISTAKE_CATEGORIES.includes(initialCat as MistakeCategory))
      ? (initialCat as MistakeCategory | 'untagged')
      : 'all'

  const [searchQ, setSearchQ] = useState('')
  const [catFilter, setCatFilter] = useState<MistakeCategory | 'all' | 'untagged'>(validInitialCat)
  const [busy, setBusy] = useState(false)
  const [undoItem, setUndoItem] = useState<WrongQueueItem | null>(null)

  const queue = useLiveQuery(() => db.queue.toArray(), [], [])
  const attempts = useLiveQuery(() => db.attempts.toArray(), [], [])
  const bookmarks = useLiveQuery(() => db.bookmarks.orderBy('createdAt').reverse().toArray(), [], [])
  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), [], [])
  const mistakeTags = useLiveQuery(() => db.mistakeTags.toArray(), [], [])
  const allSnapshots = useLiveQuery(() => db.snapshots.toArray(), [], [])

  const snapMap = useMemo(() => {
    const m = new Map<string, (typeof allSnapshots)[number]>()
    for (const s of allSnapshots) m.set(`${s.ref.id}:${s.ref.sha256}`, s)
    return m
  }, [allSnapshots])

  const tagMap = useMemo(() => {
    const m = new Map<string, MistakeCategory>()
    for (const t of mistakeTags) m.set(t.questionId, t.category)
    return m
  }, [mistakeTags])

  const partitioned = useMemo(
    () => partitionQueue(queue, snapMap, manifest),
    [queue, snapMap, manifest],
  )

  const overdueItems = useMemo(() => {
    const threshold = Date.now() - 86_400_000
    return partitioned.due.filter(x => x.item.dueAt < threshold)
  }, [partitioned.due])

  const notebookItems = useMemo(() => {
    const sorted = attempts.filter(a => a.correct !== null).sort((a, b) => a.gradedAt - b.gradedAt)
    const latestWrong = new Map<string, (typeof attempts)[number]>()
    for (const a of sorted) {
      if (a.correct === false) latestWrong.set(a.ref.id, a)
      else latestWrong.delete(a.ref.id)
    }
    return Array.from(latestWrong.values())
      .sort((a, b) => b.gradedAt - a.gradedAt)
      .map(a => ({
        attempt: a,
        snapshot: snapMap.get(`${a.ref.id}:${a.ref.sha256}`),
        category: tagMap.get(a.ref.id) ?? null,
      }))
  }, [attempts, snapMap, tagMap])

  const categoryCounts = useMemo(() => {
    const counts: Record<MistakeCategory | 'untagged', number> = {
      conceptual: 0,
      calculation: 0,
      misread: 0,
      'time-pressure': 0,
      guessing: 0,
      untagged: 0,
    }
    for (const item of notebookItems) {
      if (item.category) counts[item.category]++
      else counts.untagged++
    }
    return counts
  }, [notebookItems])

  const filteredNotebook = useMemo(() => {
    if (catFilter === 'all') return notebookItems
    if (catFilter === 'untagged') return notebookItems.filter(x => x.category === null)
    return notebookItems.filter(x => x.category === catFilter)
  }, [notebookItems, catFilter])

  const setTab = (next: RevTab) => {
    const p = new URLSearchParams(params)
    p.set('tab', next)
    setParams(p, { replace: true })
  }

  const selectCategory = (next: MistakeCategory | 'all' | 'untagged') => {
    setCatFilter(next)
    const p = new URLSearchParams(params)
    p.set('tab', 'notebook')
    if (next === 'all') p.delete('cat')
    else p.set('cat', next)
    setParams(p, { replace: true })
  }

  const startDueDrill = async () => {
    if (partitioned.due.length === 0 || busy) return
    setBusy(true)
    try {
      const snaps = partitioned.due
        .map(x => x.snapshot)
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
        .slice(0, 50)
      if (snaps.length === 0) return
      const sess = await createSession({
        mode: 'revision',
        label: `Due revision (${snaps.length} ${snaps.length === 1 ? 'question' : 'questions'})`,
        version: manifest?.version ?? '0'.repeat(64),
        pools: [],
        shuffled: false,
        snapshots: snaps,
        durationMinutes: null,
        penaltyHundredths: 0,
      })
      navigate(`/practice/${sess.id}`)
    } finally {
      setBusy(false)
    }
  }

  const startNotebookDrill = async (overrideCat?: MistakeCategory | 'all' | 'untagged') => {
    const activeCat = overrideCat ?? catFilter
    const items =
      activeCat === 'all'
        ? notebookItems
        : activeCat === 'untagged'
          ? notebookItems.filter(x => x.category === null)
          : notebookItems.filter(x => x.category === activeCat)
    const snaps = items
      .map(x => x.snapshot)
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .slice(0, 30)
    if (snaps.length === 0) return
    const label =
      activeCat === 'all'
        ? 'Mistake Notebook drill'
        : `${activeCat === 'untagged' ? 'Untagged' : MISTAKE_META[activeCat].label} drill`
    const sess = await createSession({
      mode: 'practice',
      label: `${label} (${snaps.length})`,
      version: manifest?.version ?? '0'.repeat(64),
      pools: [],
      shuffled: true,
      snapshots: snaps,
      durationMinutes: null,
      penaltyHundredths: 0,
    })
    navigate(`/practice/${sess.id}`)
  }

  const startBookmarkDrill = async () => {
    const snaps = bookmarks
      .map(b => snapMap.get(`${b.ref.id}:${b.ref.sha256}`))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .slice(0, 50)
    if (snaps.length === 0) return
    const sess = await createSession({
      mode: 'practice',
      label: `Bookmarked drill (${snaps.length})`,
      version: manifest?.version ?? '0'.repeat(64),
      pools: [],
      shuffled: true,
      snapshots: snaps,
      durationMinutes: null,
      penaltyHundredths: 0,
    })
    navigate(`/practice/${sess.id}`)
  }

  const searchMatches = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    if (!q) return []
    return allSnapshots
      .filter(
        s =>
          s.row.question.toLowerCase().includes(q) ||
          s.row.topic.toLowerCase().includes(q) ||
          s.row.subtopic.toLowerCase().includes(q) ||
          s.row.explanation.toLowerCase().includes(q),
      )
      .slice(0, 40)
  }, [allSnapshots, searchQ])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--ink)] tracking-tight m-0">
            Revision
          </h1>
          <p className="text-[14px] text-[var(--muted)] mt-1 m-0">
            Missed questions return at 10m, 1 day, 3 days, and 7 days until you recall them reliably.
          </p>
        </div>
        {tab === 'due' && partitioned.due.length > 0 && (
          <Button variant="primary" className="brand-button border-0 min-h-[46px]" loading={busy} onClick={startDueDrill}>
            <Play size={15} fill="currentColor" aria-hidden="true" /> Start due review ({partitioned.due.length})
          </Button>
        )}
        {tab === 'notebook' && filteredNotebook.length > 0 && (
          <Button variant="primary" className="brand-button border-0 min-h-[46px]" onClick={() => startNotebookDrill()}>
            <Play size={15} fill="currentColor" aria-hidden="true" /> Drill{' '}
            {catFilter === 'all' ? 'all mistakes' : catFilter === 'untagged' ? 'untagged' : MISTAKE_META[catFilter].short.toLowerCase()} ({filteredNotebook.length})
          </Button>
        )}
      </div>

      {/* Clear Due vs Optional Summary Strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pb-4 border-b border-[var(--line)] text-[14px] tabular-nums">
        <span>
          <strong className={partitioned.due.length > 0 ? 'text-[var(--danger)]' : 'text-[var(--success)]'}>
            {partitioned.due.length} due now
          </strong>
          {overdueItems.length > 0 && <span className="text-[var(--muted)]"> ({overdueItems.length} overdue)</span>}
        </span>
        <span className="text-[var(--muted)]">·</span>
        <span className="text-[var(--muted)]">
          Optional review: <strong className="text-[var(--ink)]">{notebookItems.length}</strong> unresolved mistakes ·{' '}
          <strong className="text-[var(--ink)]">{bookmarks.length}</strong> bookmarked ·{' '}
          <strong className="text-[var(--ink)]">{notes.length}</strong> notes
        </span>
      </div>

      {/* Tabs: Due work clearly separated from optional review */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Revision views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'due'}
          onClick={() => setTab('due')}
          className={`btn-touch px-3.5 rounded-xl text-[14px] font-semibold cursor-pointer transition-colors ${
            tab === 'due'
              ? 'bg-[var(--action)] text-[var(--on-action)]'
              : 'bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] hover:bg-[var(--surface-alt)]'
          }`}
        >
          Due now ({partitioned.due.length})
        </button>

        <span className="hidden sm:inline text-[var(--line-strong)] px-1" aria-hidden="true">|</span>

        {([
          { id: 'notebook' as const, label: `Mistake Notebook (${notebookItems.length})` },
          { id: 'bookmarks' as const, label: `Bookmarks (${bookmarks.length})` },
          { id: 'notes' as const, label: `Notes (${notes.length})` },
          { id: 'search' as const, label: 'Search saved' },
        ]).map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`btn-touch px-3.5 rounded-xl text-[13px] font-semibold cursor-pointer transition-colors ${
              tab === t.id
                ? 'bg-[var(--action-soft)] text-[var(--action)] border border-[var(--action)]/40'
                : 'bg-[var(--surface)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {undoItem && (
        <Banner
          tone="info"
          action={
            <Button
              size="sm"
              onClick={async () => {
                await restoreWrongQueueItem(undoItem)
                setUndoItem(null)
              }}
            >
              Undo
            </Button>
          }
        >
          Removed question from your review queue.
        </Banner>
      )}

      {tab === 'due' && (
        <div className="space-y-6">
          {partitioned.due.length === 0 && partitioned.upcoming.length === 0 ? (
            <EmptyState
              title="Nothing due right now"
              description="Questions you miss during practice or timed tests automatically join this schedule."
            />
          ) : (
            <>
              {partitioned.due.length === 0 ? (
                <p className="text-[14px] text-[var(--success)] font-medium m-0">
                  All due reviews are caught up. Upcoming scheduled items are listed below as optional preview.
                </p>
              ) : (
                <section className="space-y-2">
                  <h2 className="text-[15px] font-bold text-[var(--ink)] m-0">Due work</h2>
                  <div className="surface-card divide-y divide-[var(--line)] px-4 sm:px-5">
                    {partitioned.due.map(({ item, snapshot }) => {
                      const isOverdue = item.dueAt < Date.now() - 86_400_000
                      const tag = tagMap.get(item.ref.id)
                      return (
                        <article key={item.ref.id} className="py-3.5 flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
                              <span className={`font-semibold ${isOverdue ? 'text-[var(--danger)]' : 'text-[var(--warning)]'}`}>
                                {isOverdue ? 'Overdue' : 'Due now'}
                              </span>
                              <span className="font-semibold text-[var(--ink)]">{snapshot?.row.topic ?? item.ref.topicKey}</span>
                              <span className="text-[var(--muted)]">· {diffLabel(item.ref.difficulty)}</span>
                              {tag && (
                                <button
                                  type="button"
                                  onClick={() => selectCategory(tag)}
                                  className="text-[var(--action)] font-medium hover:underline cursor-pointer bg-transparent border-0 p-0 text-[13px]"
                                >
                                  · {MISTAKE_META[tag].short}
                                </button>
                              )}
                              <span className="text-[var(--muted)] tabular-nums">· Step {item.streak + 1} of 4</span>
                            </div>
                            <p className="text-[14px] text-[var(--ink)] m-0 leading-snug">
                              {snapshot?.row.question ?? item.ref.id}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Remove from review queue"
                            onClick={async () => {
                              const prev = await removeWrongQueueItem(item.ref.id)
                              if (prev) setUndoItem(prev)
                            }}
                          >
                            <Trash2 size={15} />
                          </Button>
                        </article>
                      )
                    })}
                  </div>
                </section>
              )}

              {partitioned.upcoming.length > 0 && (
                <section className="space-y-2 pt-2">
                  <h2 className="text-[15px] font-bold text-[var(--muted)] m-0">
                    Upcoming ({partitioned.upcoming.length}) · Not due yet
                  </h2>
                  <div className="divide-y divide-[var(--line)] border-t border-b border-[var(--line)]">
                    {partitioned.upcoming.map(({ item, snapshot }) => (
                      <article key={item.ref.id} className="py-3 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
                          <span className="font-semibold text-[var(--ink)]">{snapshot?.row.topic ?? item.ref.topicKey}</span>
                          <span className="text-[var(--muted)]">· {diffLabel(item.ref.difficulty)}</span>
                          <span className="text-[var(--muted)] tabular-nums">· Step {item.streak}/4</span>
                        </div>
                        <p className="text-[13px] text-[var(--action)] font-medium m-0">
                          {explainNextReview(item.dueAt)}
                        </p>
                        <p className="text-[14px] text-[var(--muted)] m-0 leading-snug line-clamp-2">
                          {snapshot?.row.question ?? item.ref.id}
                        </p>
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'notebook' && (
        <div className="space-y-5">
          {notebookItems.length === 0 ? (
            <EmptyState
              title="No unresolved mistakes"
              description="Any question whose latest answer is wrong appears here so you can tag the cause and drill it."
            />
          ) : (
            <>
              {/* Interactive Mistake Category Filter Row */}
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by mistake category">
                <button
                  type="button"
                  aria-pressed={catFilter === 'all'}
                  onClick={() => selectCategory('all')}
                  className={`min-h-[40px] px-3.5 rounded-xl border text-[13px] font-semibold cursor-pointer tabular-nums ${
                    catFilter === 'all' ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent' : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink)]'
                  }`}
                >
                  All ({notebookItems.length})
                </button>
                {MISTAKE_CATEGORIES.map(c => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={catFilter === c}
                    onClick={() => selectCategory(c)}
                    className={`min-h-[40px] px-3.5 rounded-xl border text-[13px] font-semibold cursor-pointer tabular-nums ${
                      catFilter === c ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent' : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink)]'
                    }`}
                  >
                    {MISTAKE_META[c].short} ({categoryCounts[c]})
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={catFilter === 'untagged'}
                  onClick={() => selectCategory('untagged')}
                  className={`min-h-[40px] px-3.5 rounded-xl border text-[13px] font-semibold cursor-pointer tabular-nums ${
                    catFilter === 'untagged' ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent' : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink)]'
                  }`}
                >
                  Untagged ({categoryCounts.untagged})
                </button>
              </div>

              {filteredNotebook.length === 0 ? (
                <EmptyState
                  title="No questions in this category"
                  description="Tag wrong answers while reviewing or pick another category."
                  action={<Button onClick={() => selectCategory('all')}>Show all mistakes</Button>}
                />
              ) : (
                <div className="space-y-4">
                  {filteredNotebook.map(({ attempt, snapshot, category }) => (
                    <article key={attempt.ref.id} className="surface-card p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                          <BookOpenCheck size={14} className="text-[var(--action)]" aria-hidden="true" />
                          {snapshot?.row.topic ?? attempt.ref.topicKey} · {diffLabel(attempt.ref.difficulty)}
                        </span>
                        <span className="text-[var(--muted)]">Last missed {formatShortDate(attempt.gradedAt)}</span>
                      </div>
                      {snapshot ? <QuestionBody text={snapshot.row.question} compact /> : <p className="text-sm text-[var(--muted)] m-0">{attempt.ref.id}</p>}
                      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[var(--line)]">
                        <span className="text-[13px] text-[var(--muted)] mr-1">Tag:</span>
                        {MISTAKE_CATEGORIES.map(c => (
                          <button
                            key={c}
                            type="button"
                            aria-pressed={category === c}
                            onClick={() =>
                              category === c ? removeMistakeTag(attempt.ref.id) : saveMistakeTag(attempt.ref.id, c)
                            }
                            className={`px-3 min-h-[36px] rounded-lg border text-[13px] font-medium cursor-pointer ${
                              category === c
                                ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent'
                                : 'bg-[var(--surface-alt)] text-[var(--ink)] border-[var(--line)]'
                            }`}
                          >
                            {MISTAKE_META[c].short}
                          </button>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'bookmarks' && (
        <div className="space-y-4">
          {bookmarks.length > 0 && (
            <div className="flex justify-end">
              <Button variant="secondary" onClick={startBookmarkDrill}>
                <Play size={15} aria-hidden="true" /> Practice bookmarked ({bookmarks.length})
              </Button>
            </div>
          )}
          {bookmarks.length === 0 ? (
            <EmptyState title="No bookmarks yet" description="Save tricky questions during practice or review to revisit them here." />
          ) : (
            <div className="space-y-3">
              {bookmarks.map(b => {
                const snap = snapMap.get(`${b.ref.id}:${b.ref.sha256}`)
                return (
                  <article key={b.ref.id} className="surface-card p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--action)]">
                        <Bookmark size={14} fill="currentColor" aria-hidden="true" />
                        {snap?.row.topic ?? b.ref.topicKey} · {diffLabel(b.ref.difficulty)}
                      </span>
                      <Button size="sm" variant="ghost" onClick={() => toggleBookmark(b.ref, snap)}>
                        Remove
                      </Button>
                    </div>
                    {snap ? <QuestionBody text={snap.row.question} compact /> : <p className="text-sm text-[var(--muted)]">{b.ref.id}</p>}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'notes' && (
        notes.length === 0 ? (
          <EmptyState title="No saved notes" description="Add private notes while practicing or reviewing to keep your shortcuts handy." />
        ) : (
          <div className="space-y-3">
            {notes.map(n => {
              const snap = snapMap.get(`${n.ref.id}:${n.ref.sha256}`)
              return (
                <article key={n.ref.id} className="surface-card p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                    <span className="font-semibold text-[var(--ink)]">
                      {snap?.row.topic ?? n.ref.topicKey} · {diffLabel(n.ref.difficulty)}
                    </span>
                    <span className="inline-flex items-center gap-2 text-[var(--muted)]">
                      {n.flagged && (
                        <span className="inline-flex items-center gap-1 text-[var(--warning)] font-semibold">
                          <Flag size={13} aria-hidden="true" /> Flagged
                        </span>
                      )}
                      {formatShortDate(n.updatedAt)}
                    </span>
                  </div>
                  {snap && <p className="text-[13px] text-[var(--muted)] m-0 line-clamp-2">{snap.row.question}</p>}
                  {n.text && (
                    <div className="p-3 rounded-xl bg-[var(--surface-alt)] text-[14px] whitespace-pre-wrap text-[var(--ink)]">
                      {n.text}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )
      )}

      {tab === 'search' && (
        <div className="space-y-4">
          <div className="relative max-w-lg">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={searchQ}
              onChange={e => setSearchQ(e.target.value)}
              placeholder="Search your saved questions and explanations…"
              aria-label="Search saved questions"
              className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[14px]"
            />
          </div>
          <p className="text-[13px] text-[var(--muted)] m-0">
            Searches across {allSnapshots.length} saved {allSnapshots.length === 1 ? 'question' : 'questions'} stored on this device.
          </p>
          {searchQ.trim() && (
            searchMatches.length === 0 ? (
              <EmptyState title="No matches found" description={`No saved questions matched “${searchQ}”.`} />
            ) : (
              <div className="space-y-3">
                {searchMatches.map(s => (
                  <article key={`${s.ref.id}:${s.ref.sha256}`} className="surface-card p-4 space-y-2">
                    <div className="text-[13px] font-semibold text-[var(--action)]">
                      {s.row.topic} · {diffLabel(s.row.difficulty)} · {s.row.subtopic}
                    </div>
                    <QuestionBody text={s.row.question} compact />
                  </article>
                ))}
              </div>
            )
          )}
        </div>
      )}
    </div>
  )
}
