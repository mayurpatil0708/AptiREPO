import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, Play, ShieldAlert } from 'lucide-react'
import type { Difficulty, Manifest, Mode, Pool, Snapshot } from '../../domain/models.ts'
import {
  buildPoolCandidates,
  DIFFICULTY_ORDER,
  orderPoolsForAllocation,
  resolvePools,
  sampleSnapshotsFromPools,
} from '../../data/selection.ts'
import { createSession, getOpenSession } from '../../store/repository.ts'
import { parsePenaltyToHundredths } from '../../utils/format.ts'
import { Button } from '../../components/Button.tsx'
import { Banner } from '../../components/Status.tsx'
import { Dialog } from '../../components/Dialog.tsx'

export interface TestFormProps {
  manifest: Manifest
  mode: Mode
  title: string
  initialQuantCount: number
  initialReasonCount: number
  initialQuantKeys?: string[]
  initialReasonKeys?: string[]
  initialLevels: Difficulty[]
  initialDuration: number
  initialPenalty: string
  requireBothSections?: boolean
  combinedTarget?: number | null
}

export function TestForm({
  manifest,
  mode,
  title,
  initialQuantCount,
  initialReasonCount,
  initialQuantKeys,
  initialReasonKeys,
  initialLevels,
  initialDuration,
  initialPenalty,
  requireBothSections = false,
  combinedTarget = null,
}: TestFormProps) {
  const navigate = useNavigate()
  const quantTopics = useMemo(
    () => manifest.topics.filter(t => t.section === 'Quantitative Aptitude'),
    [manifest],
  )
  const reasonTopics = useMemo(
    () => manifest.topics.filter(t => t.section === 'Reasoning Aptitude'),
    [manifest],
  )

  const [quantKeys, setQuantKeys] = useState<string[]>(
    () => initialQuantKeys ?? quantTopics.map(t => t.key),
  )
  const [reasonKeys, setReasonKeys] = useState<string[]>(
    () => initialReasonKeys ?? reasonTopics.map(t => t.key),
  )
  const [quantCount, setQuantCount] = useState(initialQuantCount)
  const [reasonCount, setReasonCount] = useState(initialReasonCount)
  const [levels, setLevels] = useState<Difficulty[]>(initialLevels)
  const [duration, setDuration] = useState(initialDuration)
  const [penaltyText, setPenaltyText] = useState(initialPenalty)
  const [shuffle, setShuffle] = useState(true)
  const [showPicker, setShowPicker] = useState<'none' | 'quant' | 'reason'>('none')

  const [preparing, setPreparing] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [readyData, setReadyData] = useState<{
    pools: Pool[]
    snapshots: Snapshot[]
    penaltyH: number
  } | null>(null)
  const [conflictOpen, setConflictOpen] = useState(false)

  const penaltyH = useMemo(() => parsePenaltyToHundredths(penaltyText), [penaltyText])
  const quantCap = useMemo(
    () => buildPoolCandidates(manifest, quantKeys, levels).reduce((s, c) => s + c.capacity, 0),
    [manifest, quantKeys, levels],
  )
  const reasonCap = useMemo(
    () => buildPoolCandidates(manifest, reasonKeys, levels).reduce((s, c) => s + c.capacity, 0),
    [manifest, reasonKeys, levels],
  )

  const totalWanted = combinedTarget !== null ? combinedTarget : quantCount + reasonCount
  const validQuant = combinedTarget !== null || (quantCount >= 0 && quantCount <= quantCap)
  const validReason = combinedTarget !== null || (reasonCount >= 0 && reasonCount <= reasonCap)
  const sectionCheck =
    combinedTarget !== null
      ? quantCap + reasonCap >= combinedTarget
      : requireBothSections
        ? quantCount >= 1 && reasonCount >= 1
        : quantCount + reasonCount >= 1

  const isValid =
    levels.length > 0 &&
    penaltyH !== null &&
    Number.isSafeInteger(duration) &&
    duration >= 1 &&
    duration <= 240 &&
    totalWanted >= (requireBothSections ? 2 : 1) &&
    totalWanted <= 200 &&
    validQuant &&
    validReason &&
    sectionCheck

  const toggleKey = (list: string[], setList: (next: string[]) => void, key: string) => {
    setList(list.includes(key) ? list.filter(k => k !== key) : [...list, key])
  }

  const toggleLevel = (lv: Difficulty) => {
    setLevels(prev =>
      prev.includes(lv) ? prev.filter(x => x !== lv) : DIFFICULTY_ORDER.filter(x => x === lv || prev.includes(x)),
    )
  }

  const previewAllocation = useMemo(() => {
    if (!isValid) return []
    try {
      if (combinedTarget !== null) {
        const allCands = buildPoolCandidates(manifest, [...quantKeys, ...reasonKeys], levels)
        return resolvePools(orderPoolsForAllocation(allCands, 0), combinedTarget)
      }
      const pools: Pool[] = []
      if (quantCount > 0) {
        pools.push(...resolvePools(orderPoolsForAllocation(buildPoolCandidates(manifest, quantKeys, levels), 0), quantCount))
      }
      if (reasonCount > 0) {
        pools.push(...resolvePools(orderPoolsForAllocation(buildPoolCandidates(manifest, reasonKeys, levels), 0), reasonCount))
      }
      return pools
    } catch {
      return []
    }
  }, [isValid, manifest, quantKeys, reasonKeys, levels, quantCount, reasonCount, combinedTarget])

  const prepareReady = async () => {
    if (!isValid || penaltyH === null) return
    setError(null)
    setPreparing(true)
    try {
      let pools: Pool[] = []
      if (combinedTarget !== null) {
        const cands = buildPoolCandidates(manifest, [...quantKeys, ...reasonKeys], levels)
        pools = resolvePools(orderPoolsForAllocation(cands, shuffle ? Math.floor(Math.random() * Math.max(1, cands.length)) : 0), combinedTarget)
      } else {
        if (quantCount > 0) {
          const qc = buildPoolCandidates(manifest, quantKeys, levels)
          pools.push(...resolvePools(orderPoolsForAllocation(qc, shuffle ? Math.floor(Math.random() * Math.max(1, qc.length)) : 0), quantCount))
        }
        if (reasonCount > 0) {
          const rc = buildPoolCandidates(manifest, reasonKeys, levels)
          pools.push(...resolvePools(orderPoolsForAllocation(rc, shuffle ? Math.floor(Math.random() * Math.max(1, rc.length)) : 0), reasonCount))
        }
      }
      const snapshots = await sampleSnapshotsFromPools(manifest, pools, shuffle, true)
      setReadyData({ pools, snapshots, penaltyH })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare test data.')
    } finally {
      setPreparing(false)
    }
  }

  const startExam = async (replaceOpen: boolean) => {
    if (!readyData) return
    setStarting(true)
    setError(null)
    try {
      const open = await getOpenSession()
      if (open && !replaceOpen) {
        setConflictOpen(true)
        setStarting(false)
        return
      }
      const sess = await createSession({
        mode,
        label: title,
        version: manifest.version,
        pools: readyData.pools,
        shuffled: shuffle,
        snapshots: readyData.snapshots,
        durationMinutes: duration,
        penaltyHundredths: readyData.penaltyH,
        replaceExistingOpen: replaceOpen,
      })
      setConflictOpen(false)
      navigate(`/exam/${sess.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start exam.')
    } finally {
      setStarting(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="surface-card p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Quant Section */}
          <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)]/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-sm text-[var(--ink)]">Quantitative Aptitude</span>
              <button
                type="button"
                onClick={() => setShowPicker(p => (p === 'quant' ? 'none' : 'quant'))}
                className="text-xs font-semibold text-[var(--action)] hover:underline cursor-pointer"
              >
                {showPicker === 'quant' ? 'Hide topics' : `Pick topics (${quantKeys.length}/${quantTopics.length})`}
              </button>
            </div>
            {combinedTarget === null && (
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="quant-count" className="text-sm text-[var(--muted)]">
                  Questions
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="quant-count"
                    type="number"
                    min={requireBothSections ? 1 : 0}
                    max={200}
                    value={quantCount}
                    onChange={e => setQuantCount(Math.max(0, Math.floor(Number(e.target.value))))}
                    className="w-24 min-h-[42px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-semibold tabular-nums"
                  />
                  <span className="text-xs text-[var(--muted)] tabular-nums">/ {quantCap}</span>
                </div>
              </div>
            )}
            {!validQuant && (
              <p className="text-xs text-[var(--danger)] m-0">
                Requested {quantCount}, available {quantCap}.
              </p>
            )}
            {showPicker === 'quant' && (
              <div className="pt-2 border-t border-[var(--line)] space-y-2 max-h-56 overflow-y-auto">
                <div className="flex gap-2 text-xs">
                  <button type="button" onClick={() => setQuantKeys(quantTopics.map(t => t.key))} className="text-[var(--action)] underline cursor-pointer">Select all</button>
                  <button type="button" onClick={() => setQuantKeys([])} className="text-[var(--muted)] underline cursor-pointer">Clear</button>
                </div>
                {quantTopics.map(t => (
                  <label key={t.key} className="flex items-center gap-2 text-xs text-[var(--ink)] cursor-pointer py-0.5">
                    <input
                      type="checkbox"
                      checked={quantKeys.includes(t.key)}
                      onChange={() => toggleKey(quantKeys, setQuantKeys, t.key)}
                      className="accent-[var(--action)]"
                    />
                    <span>{t.topic}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Reasoning Section */}
          <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)]/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-sm text-[var(--ink)]">Reasoning Aptitude</span>
              <button
                type="button"
                onClick={() => setShowPicker(p => (p === 'reason' ? 'none' : 'reason'))}
                className="text-xs font-semibold text-[var(--action)] hover:underline cursor-pointer"
              >
                {showPicker === 'reason' ? 'Hide topics' : `Pick topics (${reasonKeys.length}/${reasonTopics.length})`}
              </button>
            </div>
            {combinedTarget === null && (
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="reason-count" className="text-sm text-[var(--muted)]">
                  Questions
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="reason-count"
                    type="number"
                    min={requireBothSections ? 1 : 0}
                    max={200}
                    value={reasonCount}
                    onChange={e => setReasonCount(Math.max(0, Math.floor(Number(e.target.value))))}
                    className="w-24 min-h-[42px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-semibold tabular-nums"
                  />
                  <span className="text-xs text-[var(--muted)] tabular-nums">/ {reasonCap}</span>
                </div>
              </div>
            )}
            {!validReason && (
              <p className="text-xs text-[var(--danger)] m-0">
                Requested {reasonCount}, available {reasonCap}.
              </p>
            )}
            {showPicker === 'reason' && (
              <div className="pt-2 border-t border-[var(--line)] space-y-2 max-h-56 overflow-y-auto">
                <div className="flex gap-2 text-xs">
                  <button type="button" onClick={() => setReasonKeys(reasonTopics.map(t => t.key))} className="text-[var(--action)] underline cursor-pointer">Select all</button>
                  <button type="button" onClick={() => setReasonKeys([])} className="text-[var(--muted)] underline cursor-pointer">Clear</button>
                </div>
                {reasonTopics.map(t => (
                  <label key={t.key} className="flex items-center gap-2 text-xs text-[var(--ink)] cursor-pointer py-0.5">
                    <input
                      type="checkbox"
                      checked={reasonKeys.includes(t.key)}
                      onChange={() => toggleKey(reasonKeys, setReasonKeys, t.key)}
                      className="accent-[var(--action)]"
                    />
                    <span>{t.topic}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Levels, Duration, Penalty */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[var(--line)]">
          <div className="space-y-2">
            <span className="block text-sm font-semibold text-[var(--ink)]">Difficulty mix</span>
            <div className="flex flex-wrap gap-2">
              {DIFFICULTY_ORDER.map(lv => {
                const active = levels.includes(lv)
                return (
                  <button
                    key={lv}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleLevel(lv)}
                    className={`px-3 py-1.5 min-h-[40px] rounded-xl border text-xs font-semibold cursor-pointer ${
                      active
                        ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent'
                        : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--line)]'
                    }`}
                  >
                    {lv === 'easy' ? 'Easy' : lv === 'medium' ? 'Medium' : 'Hard'}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="exam-duration" className="block text-sm font-semibold text-[var(--ink)]">
              Duration (minutes)
            </label>
            <input
              id="exam-duration"
              type="number"
              min={1}
              max={240}
              value={duration}
              onChange={e => setDuration(Math.floor(Number(e.target.value)))}
              className="w-32 min-h-[42px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-semibold tabular-nums"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="exam-penalty" className="block text-sm font-semibold text-[var(--ink)]">
              Wrong-answer penalty
            </label>
            <div className="flex items-center gap-2">
              <span className="text-sm text-[var(--muted)]">−</span>
              <input
                id="exam-penalty"
                type="text"
                inputMode="decimal"
                value={penaltyText}
                onChange={e => setPenaltyText(e.target.value)}
                placeholder="0.25"
                className="w-28 min-h-[42px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-semibold tabular-nums"
              />
              <span className="text-xs text-[var(--muted)]">(0.00–1.00)</span>
            </div>
            {penaltyH === null && (
              <p className="text-xs text-[var(--danger)] m-0">Enter a value between 0.00 and 1.00.</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--line)]">
          <div className="text-sm text-[var(--ink)] tabular-nums space-x-4">
            <span>Total: <strong>{totalWanted}</strong> questions</span>
            <span>Max marks: <strong>{totalWanted}</strong></span>
            <span>Correct: <strong>+1</strong></span>
            <span>Wrong: <strong>{penaltyH ? `−${(penaltyH / 100).toFixed(2)}` : '0'}</strong></span>
            <span>Blank: <strong>0</strong></span>
          </div>
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={shuffle}
              onChange={e => setShuffle(e.target.checked)}
              className="w-4 h-4 accent-[var(--action)]"
            />
            <span>Shuffle questions</span>
          </label>
        </div>

        {previewAllocation.length > 0 && (
          <details className="text-xs text-[var(--muted)]">
            <summary className="cursor-pointer font-medium text-[var(--ink)]">
              Preview allocation ({previewAllocation.length} topic-level pools)
            </summary>
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 tabular-nums">
              {previewAllocation.map((p, i) => {
                const name = manifest.topics.find(t => t.key === p.topicKey)?.topic ?? p.topicKey
                return (
                  <div key={i} className="flex justify-between px-2.5 py-1 rounded bg-[var(--surface-alt)]">
                    <span className="truncate pr-2">{name} · {p.difficulty}</span>
                    <span className="font-semibold text-[var(--ink)]">{p.count}</span>
                  </div>
                )
              })}
            </div>
          </details>
        )}

        <Banner tone="info" title="Strict simulation rules">
          One continuous wall clock spans both sections. Switching tabs records a warning (no marks deducted). Answers, explanations, and correctness stay sealed until final submission.
        </Banner>

        {error && <Banner tone="danger" title="Error">{error}</Banner>}

        <div className="flex justify-end">
          <Button variant="primary" size="lg" disabled={!isValid} loading={preparing} onClick={prepareReady}>
            <Check size={18} aria-hidden="true" />
            <span>Review setup & preload questions</span>
          </Button>
        </div>
      </div>

      {/* Ready Confirmation Dialog (preloaded BEFORE starting clock) */}
      <Dialog
        open={readyData !== null}
        title="Ready to start your timed test?"
        description="Questions are preloaded and ready on this device."
        onClose={() => setReadyData(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReadyData(null)}>Back to setup</Button>
            <Button variant="primary" loading={starting} onClick={() => startExam(false)}>
              <Play size={16} aria-hidden="true" /> Start timer & begin
            </Button>
          </>
        }
      >
        {readyData && (
          <div className="space-y-3 text-sm text-[var(--ink)] tabular-nums">
            <p className="m-0"><strong>{title}</strong></p>
            <ul className="list-disc pl-5 space-y-1 text-[var(--muted)]">
              <li><strong className="text-[var(--ink)]">{readyData.snapshots.length}</strong> questions ready ({combinedTarget === null ? `${quantCount} Quantitative · ${reasonCount} Reasoning` : 'mixed weak-area selection'})</li>
              <li>Timer: <strong className="text-[var(--ink)]">{duration} minutes</strong> (starts when you click Start)</li>
              <li>Scoring: +1 right, {readyData.penaltyH ? `−${(readyData.penaltyH / 100).toFixed(2)}` : '0'} wrong, 0 blank</li>
              <li>Auto-submits when the clock reaches 00:00, even if you close this tab</li>
            </ul>
            <div className="flex items-start gap-2 p-3 rounded-xl bg-[var(--warning-bg)] text-[var(--warning)] text-xs">
              <ShieldAlert size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
              <span>Closing or reloading the tab does not pause the exam clock.</span>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog
        open={conflictOpen}
        title="Replace active session?"
        description="Only one open session is allowed per browser."
        onClose={() => setConflictOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConflictOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={starting} onClick={() => startExam(true)}>
              Finalize old & start exam
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--muted)] m-0">
          Starting this exam will finalize and grade your current open session immediately.
        </p>
      </Dialog>
    </div>
  )
}
