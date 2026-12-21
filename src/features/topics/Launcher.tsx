import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Play } from 'lucide-react'
import type { Difficulty, Manifest, Mode, Snapshot, TopicEntry } from '../../domain/models.ts'
import { db } from '../../store/db.ts'
import { getMergedSubtopics, loadFilesBounded } from '../../data/catalog.ts'
import {
  buildPoolCandidates,
  DIFFICULTY_ORDER,
  orderPoolsForAllocation,
  resolvePools,
  sampleSnapshotsFromPools,
} from '../../data/selection.ts'
import { createSession, getOpenSession } from '../../store/repository.ts'
import { FilterChips } from '../../components/FilterChips.tsx'
import { Button } from '../../components/Button.tsx'
import { Banner } from '../../components/Status.tsx'
import { Dialog } from '../../components/Dialog.tsx'
import { shuffleCopy } from '../../utils/shuffle.ts'

export type PoolFilterMode = 'all' | 'unattempted' | 'incorrect' | 'bookmarked'

export function Launcher({
  manifest,
  topic,
  initialLevels,
  initialSubtopics,
}: {
  manifest: Manifest
  topic: TopicEntry
  initialLevels?: Difficulty[]
  initialSubtopics?: string[]
}) {
  const navigate = useNavigate()
  const busyRef = useRef(false)
  const [levels, setLevels] = useState<Difficulty[]>(
    initialLevels && initialLevels.length > 0 ? initialLevels : ['easy'],
  )
  const [selectedSubs, setSelectedSubs] = useState<string[]>(initialSubtopics ?? [])
  const [poolMode, setPoolMode] = useState<PoolFilterMode>('all')
  const [count, setCount] = useState<number>(10)
  const [shuffle, setShuffle] = useState(true)
  const [timed, setTimed] = useState(false)
  const [minutes, setMinutes] = useState<number>(15)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflictSession, setConflictSession] = useState<{ id: string; mode: Mode } | null>(null)
  const [exactUnattempted, setExactUnattempted] = useState<number | null>(null)
  const unattemptedSeqRef = useRef(0)

  const closeConflict = useCallback(() => setConflictSession(null), [])

  const attempts = useLiveQuery(
    () => db.attempts.where('ref.topicKey').equals(topic.key).toArray(),
    [topic.key],
    [],
  )
  const bookmarks = useLiveQuery(
    () => db.bookmarks.filter(b => b.ref.topicKey === topic.key).toArray(),
    [topic.key],
    [],
  )

  const attemptedIds = useMemo(
    () => new Set(attempts.filter(a => a.correct !== null).map(a => a.ref.id)),
    [attempts],
  )
  const incorrectIds = useMemo(() => {
    const sorted = attempts.filter(a => a.correct !== null).sort((a, b) => a.gradedAt - b.gradedAt)
    const latest = new Map<string, boolean>()
    for (const a of sorted) latest.set(a.ref.id, Boolean(a.correct))
    const out = new Set<string>()
    for (const [id, ok] of latest.entries()) if (!ok) out.add(id)
    return out
  }, [attempts])
  const topicBookmarkIds = useMemo(
    () => new Set(bookmarks.map(b => b.ref.id)),
    [bookmarks],
  )

  const subtopics = useMemo(() => getMergedSubtopics(topic, levels), [topic, levels])
  const visibleSubtopics = useMemo(
    () => subtopics.filter(s => s.count > 0 || selectedSubs.includes(s.label)),
    [subtopics, selectedSubs],
  )

  const baseAvailable = useMemo(() => {
    const candidates = buildPoolCandidates(
      manifest,
      [topic.key],
      levels,
      selectedSubs.length > 0 ? { [topic.key]: selectedSubs } : undefined,
    )
    return candidates.reduce((sum, c) => sum + c.capacity, 0)
  }, [manifest, topic.key, levels, selectedSubs])

  // Compute EXACT unattempted count when unattempted mode is active & subtopics are selected
  useEffect(() => {
    const seq = ++unattemptedSeqRef.current
    if (poolMode !== 'unattempted' || levels.length === 0 || baseAvailable === 0) {
      setExactUnattempted(null)
      return
    }
    if (selectedSubs.length === 0) {
      const attInLevels = new Set(
        attempts.filter(a => a.correct !== null && levels.includes(a.ref.difficulty)).map(a => a.ref.id),
      ).size
      setExactUnattempted(Math.max(0, baseAvailable - attInLevels))
      return
    }
    let cancelled = false
    const subSet = new Set(selectedSubs)
    loadFilesBounded(
      manifest,
      levels.map(lv => ({ topic, difficulty: lv })),
      3,
    )
      .then(loaded => {
        if (cancelled || unattemptedSeqRef.current !== seq) return
        const seen = new Set<string>()
        for (const lv of levels) {
          const rows = loaded.get(`${topic.key}:${lv}`) ?? []
          for (const r of rows) {
            if (subSet.has(r.subtopic) && !attemptedIds.has(r.id)) seen.add(r.id)
          }
        }
        setExactUnattempted(seen.size)
      })
      .catch(() => {
        if (!cancelled && unattemptedSeqRef.current === seq) setExactUnattempted(null)
      })
    return () => {
      cancelled = true
    }
  }, [poolMode, levels, selectedSubs, baseAvailable, attempts, attemptedIds, manifest, topic])

  const available = useMemo(() => {
    if (poolMode === 'all') return baseAvailable
    if (poolMode === 'incorrect') return incorrectIds.size
    if (poolMode === 'bookmarked') return topicBookmarkIds.size
    return exactUnattempted ?? Math.max(0, baseAvailable)
  }, [poolMode, baseAvailable, incorrectIds.size, topicBookmarkIds.size, exactUnattempted])

  // Auto-clamp count cleanly whenever available shrinks (e.g. Hard-only subtopic with 4 Qs opens with count=4!)
  useEffect(() => {
    if (available > 0 && count > Math.min(200, available)) {
      setCount(Math.min(200, available))
    }
  }, [available, count])

  const maxAllowed = Math.min(200, available)
  const effectiveValid =
    levels.length > 0 &&
    available > 0 &&
    Number.isSafeInteger(count) &&
    count >= 1 &&
    count <= maxAllowed &&
    (!timed || (Number.isSafeInteger(minutes) && minutes >= 1 && minutes <= 240))

  const toggleLevel = (lv: Difficulty) => {
    setLevels(prev => {
      if (prev.includes(lv)) return prev.filter(x => x !== lv)
      return DIFFICULTY_ORDER.filter(x => x === lv || prev.includes(x))
    })
  }

  const toggleSub = (label: string) => {
    setSelectedSubs(prev => (prev.includes(label) ? prev.filter(x => x !== label) : [...prev, label]))
  }

  const launch = async (replaceExistingOpen: boolean) => {
    if (!effectiveValid || busyRef.current) return
    busyRef.current = true
    setError(null)
    setBusy(true)
    try {
      const open = await getOpenSession()
      if (open && !replaceExistingOpen) {
        setConflictSession({ id: open.id, mode: open.mode })
        return
      }

      let snapshots: Snapshot[] = []
      let pools = [] as ReturnType<typeof resolvePools>
      let labelSuffix = levels.map(l => (l === 'easy' ? 'Easy' : l === 'medium' ? 'Medium' : 'Hard')).join(' + ')

      if (poolMode === 'incorrect' || poolMode === 'bookmarked') {
        const ids = Array.from(poolMode === 'incorrect' ? incorrectIds : topicBookmarkIds)
        const snaps = await Promise.all(ids.map(id => db.snapshots.where('ref.id').equals(id).last()))
        const valid = snaps.filter((s): s is Snapshot => Boolean(s))
        if (valid.length === 0) {
          throw new Error(`No saved ${poolMode} questions found for this topic yet.`)
        }
        snapshots = (shuffle ? shuffleCopy(valid) : valid).slice(0, count)
        labelSuffix = poolMode === 'incorrect' ? 'Incorrect Retry' : 'Bookmarked'
      } else if (poolMode === 'unattempted') {
        // Filter FIRST across ALL eligible unattempted rows in selected levels/subtopics,
        // deduplicate by ID, THEN shuffle and slice exact requested count!
        const loaded = await loadFilesBounded(
          manifest,
          levels.map(lv => ({ topic, difficulty: lv })),
          3,
        )
        const subSet = selectedSubs.length > 0 ? new Set(selectedSubs) : null
        const seen = new Set<string>()
        const eligible: Snapshot[] = []
        for (const lv of levels) {
          const file = topic.files.find(f => f.difficulty === lv)
          if (!file) continue
          const rows = loaded.get(`${topic.key}:${lv}`) ?? []
          for (const row of rows) {
            if (seen.has(row.id) || attemptedIds.has(row.id)) continue
            if (subSet && !subSet.has(row.subtopic)) continue
            seen.add(row.id)
            eligible.push({
              ref: { id: row.id, topicKey: topic.key, difficulty: lv, sha256: file.sha256 },
              row: { ...row, options: [row.options[0], row.options[1], row.options[2], row.options[3]] },
            })
          }
        }
        if (eligible.length === 0) {
          throw new Error('All questions in this selection have already been attempted.')
        }
        if (eligible.length < count) {
          throw new Error(`Only ${eligible.length} unattempted questions are available in this selection.`)
        }
        snapshots = (shuffle ? shuffleCopy(eligible) : eligible).slice(0, count)
        labelSuffix += ' · Unattempted'
      } else {
        const candidates = buildPoolCandidates(
          manifest,
          [topic.key],
          levels,
          selectedSubs.length > 0 ? { [topic.key]: selectedSubs } : undefined,
        )
        const ordered = orderPoolsForAllocation(candidates, 0)
        pools = resolvePools(ordered, Math.min(count, candidates.reduce((s, c) => s + c.capacity, 0)))
        snapshots = await sampleSnapshotsFromPools(manifest, pools, shuffle, false)
      }

      const sess = await createSession({
        mode: 'practice',
        label: `${topic.topic} · ${labelSuffix}`,
        version: manifest.version,
        pools,
        shuffled: shuffle,
        snapshots,
        durationMinutes: timed ? minutes : null,
        penaltyHundredths: 0,
        replaceExistingOpen,
      })
      setConflictSession(null)
      navigate(`/practice/${sess.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start session.')
    } finally {
      setBusy(false)
      busyRef.current = false
    }
  }

  const levelStyles: Record<Difficulty, { desc: string; activeCls: string }> = {
    easy: { desc: 'Core formulas & quick wins', activeCls: 'border-[var(--success)] bg-[var(--success-bg)] text-[var(--success)]' },
    medium: { desc: 'Standard placement level', activeCls: 'border-[var(--action)] bg-[var(--action-soft)] text-[var(--action)]' },
    hard: { desc: 'Multi-step & tricky twists', activeCls: 'border-[var(--violet)] bg-[var(--review-bg)] text-[var(--review)]' },
  }

  const poolTabs = ([
    { val: 'all' as const, text: `All (${baseAvailable})`, show: true },
    { val: 'unattempted' as const, text: 'Unattempted', show: true },
    { val: 'incorrect' as const, text: `Incorrect (${incorrectIds.size})`, show: incorrectIds.size > 0 },
    { val: 'bookmarked' as const, text: `Bookmarked (${topicBookmarkIds.size})`, show: topicBookmarkIds.size > 0 },
  ]).filter(t => t.show)

  return (
    <div className="surface-card p-5 sm:p-7 space-y-6">
      {/* Pool Filter Tabs */}
      <div className="space-y-2.5">
        <h2 className="text-sm font-bold text-[var(--ink)] m-0">1. Choose question set</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Question pool filter">
          {poolTabs.map(t => (
            <button
              key={t.val}
              type="button"
              aria-pressed={poolMode === t.val}
              onClick={() => {
                setPoolMode(t.val)
                if (t.val === 'incorrect' && incorrectIds.size > 0) setCount(Math.min(count, incorrectIds.size))
                if (t.val === 'bookmarked' && topicBookmarkIds.size > 0) setCount(Math.min(count, topicBookmarkIds.size))
              }}
              className={`btn-touch px-3.5 rounded-xl border text-[13px] font-semibold cursor-pointer transition-colors ${
                poolMode === t.val
                  ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent'
                  : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--line)] hover:bg-[var(--surface-alt)]'
              }`}
            >
              {t.text}
            </button>
          ))}
        </div>
      </div>

      {/* Visually Distinct Difficulty Cards */}
      {(poolMode === 'all' || poolMode === 'unattempted') && (
        <>
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold text-[var(--ink)] m-0">2. Select difficulty levels</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="group" aria-label="Difficulty levels">
              {DIFFICULTY_ORDER.map(lv => {
                const active = levels.includes(lv)
                const lvCount = topic.files.find(f => f.difficulty === lv)?.count ?? 0
                const label = lv === 'easy' ? 'Easy' : lv === 'medium' ? 'Medium' : 'Hard'
                const meta = levelStyles[lv]
                return (
                  <button
                    key={lv}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleLevel(lv)}
                    className={`p-4 rounded-xl border-2 text-left transition-colors cursor-pointer ${
                      active
                        ? meta.activeCls
                        : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--line-strong)] text-[var(--ink)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold">{label}</span>
                      <span className="text-[13px] font-semibold tabular-nums opacity-85">{lvCount} Qs</span>
                    </div>
                    <p className="text-[13px] mt-1 m-0 opacity-85">{meta.desc}</p>
                  </button>
                )
              })}
            </div>
            {levels.length === 0 && (
              <p className="text-[13px] text-[var(--danger)] font-medium m-0">Choose at least one difficulty level.</p>
            )}
          </div>

          {/* Subtopics (FilterChips provides its own built-in search & All button) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--ink)] m-0">
                3. Filter subtopics <span className="font-normal text-[var(--muted)]">(optional)</span>
              </h2>
              <span className="text-[13px] font-medium text-[var(--muted)] tabular-nums">
                {visibleSubtopics.length} available
              </span>
            </div>
            <FilterChips
              items={visibleSubtopics.map(s => ({ label: s.label, count: s.count }))}
              selected={selectedSubs}
              onToggle={toggleSub}
              onClear={() => setSelectedSubs([])}
            />
          </div>
        </>
      )}

      {/* Session Presets, Count & Pace */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-[var(--line)]">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label htmlFor="launcher-count" className="text-sm font-bold text-[var(--ink)]">
              Session length
            </label>
            <span className="text-[13px] font-medium text-[var(--muted)] tabular-nums">
              Available: <strong className="text-[var(--ink)]">{available}</strong>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[
              { n: 5, label: 'Quick 5' },
              { n: 10, label: 'Focused 10' },
              { n: 20, label: 'Practice 20' },
              ...(maxAllowed > 0 && maxAllowed !== 5 && maxAllowed !== 10 && maxAllowed !== 20
                ? [{ n: maxAllowed, label: `All (${maxAllowed})` }]
                : []),
            ]
              .filter(p => p.n <= maxAllowed)
              .map(p => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setCount(p.n)}
                  className={`btn-touch px-3 rounded-xl border text-[13px] font-semibold tabular-nums cursor-pointer ${
                    count === p.n
                      ? 'bg-[var(--action-soft)] border-[var(--action)] text-[var(--action)]'
                      : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink)] hover:bg-[var(--surface-alt)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            <input
              id="launcher-count"
              type="number"
              min={1}
              max={Math.max(1, maxAllowed)}
              value={count}
              onChange={e => setCount(Math.floor(Number(e.target.value)))}
              aria-label="Custom question count"
              className="w-24 min-h-[44px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-semibold tabular-nums text-[var(--ink)]"
            />
          </div>
          <label className="inline-flex items-center gap-2 min-h-[44px] text-sm text-[var(--ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={shuffle}
              onChange={e => setShuffle(e.target.checked)}
              className="w-4 h-4 accent-[var(--action)]"
            />
            <span>Shuffle questions</span>
          </label>
        </div>

        <div className="space-y-2.5">
          <span className="block text-sm font-bold text-[var(--ink)]">Pace mode</span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={!timed}
              onClick={() => setTimed(false)}
              className={`btn-touch px-4 rounded-xl border-2 text-sm font-semibold cursor-pointer ${
                !timed
                  ? 'border-[var(--action)] bg-[var(--action-soft)] text-[var(--action)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
              }`}
            >
              Untimed
            </button>
            <button
              type="button"
              aria-pressed={timed}
              onClick={() => setTimed(true)}
              className={`btn-touch px-4 rounded-xl border-2 text-sm font-semibold cursor-pointer ${
                timed
                  ? 'border-[var(--action)] bg-[var(--action-soft)] text-[var(--action)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
              }`}
            >
              Timed
            </button>
          </div>
          {timed && (
            <div className="flex items-center gap-2 pt-1">
              <label htmlFor="launcher-minutes" className="text-sm text-[var(--muted)]">
                Minutes:
              </label>
              <input
                id="launcher-minutes"
                type="number"
                min={1}
                max={240}
                value={minutes}
                onChange={e => setMinutes(Math.floor(Number(e.target.value)))}
                className="w-24 min-h-[44px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-semibold tabular-nums text-[var(--ink)]"
              />
            </div>
          )}
        </div>
      </div>

      {error && <Banner tone="danger" title="Could not start session">{error}</Banner>}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--line)]">
        <p className="text-[13px] text-[var(--muted)] m-0">
          Progress saves automatically on this device after every action.
        </p>
        <Button
          variant="primary"
          size="lg"
          className="brand-button border-0"
          disabled={!effectiveValid}
          loading={busy}
          onClick={() => launch(false)}
        >
          <Play size={16} fill="currentColor" aria-hidden="true" />
          <span>Start {effectiveValid ? count : 0} {count === 1 ? 'question' : 'questions'}</span>
        </Button>
      </div>

      <Dialog
        open={conflictSession !== null}
        title="You already have an open session"
        description="Finish or resume your existing session before starting another."
        onClose={closeConflict}
        footer={
          <>
            <Button variant="secondary" onClick={closeConflict}>Cancel</Button>
            <Button
              variant="secondary"
              onClick={async () => {
                if (!conflictSession) return
                const existing = await db.sessions.get(conflictSession.id).catch(() => undefined)
                const mode = existing?.mode ?? conflictSession.mode
                const target = mode === 'mock' || mode === 'custom'
                  ? `/exam/${conflictSession.id}`
                  : `/practice/${conflictSession.id}`
                closeConflict()
                navigate(target)
              }}
            >
              Resume existing
            </Button>
            <Button variant="danger" loading={busy} onClick={() => launch(true)}>
              End &amp; start new
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--muted)] m-0">
          Ending your open session will finalize and grade any selected drafts immediately.
        </p>
      </Dialog>
    </div>
  )
}
