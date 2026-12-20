import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Copy, Trash2 } from 'lucide-react'
import type { Difficulty } from '../domain/models.ts'
import type { SavedTestPreset } from '../domain/extended.ts'
import { db } from '../store/db.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import { BUILDER_PRESETS, type TestPreset } from '../features/exam/presets.ts'
import { TestForm } from '../features/exam/TestForm.tsx'
import { computeAllTimeProgress } from '../features/analytics/aggregate.ts'
import { Banner, SkeletonCard } from '../components/Status.tsx'
import { useToast } from '../components/Toast.tsx'

export default function Builder() {
  const [params, setParams] = useSearchParams()
  const { push } = useToast()
  const { manifest, loading, error } = useCatalog()
  const attempts = useLiveQuery(() => db.attempts.toArray(), [], [])
  const savedPresets = useLiveQuery(() => db.customPresets.orderBy('updatedAt').reverse().toArray(), [], [])

  const fromSessionId = params.get('from')
  const fromSession = useLiveQuery(
    async () => (fromSessionId ? (await db.sessions.get(fromSessionId)) ?? null : null),
    [fromSessionId],
  )

  const urlPreset = params.get('preset')
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null)
  const validPresetId = BUILDER_PRESETS.some(p => p.id === urlPreset)
    ? (urlPreset as TestPreset['id'])
    : 'mixed-mini'

  const [presetId, setPresetId] = useState<TestPreset['id']>(validPresetId)
  useEffect(() => {
    if (urlPreset && BUILDER_PRESETS.some(p => p.id === urlPreset)) {
      setPresetId(urlPreset as TestPreset['id'])
      setActiveSavedId(null)
    }
  }, [urlPreset])

  const selectPreset = (id: TestPreset['id']) => {
    setPresetId(id)
    setActiveSavedId(null)
    const next = new URLSearchParams(params)
    next.delete('from')
    next.set('preset', id)
    setParams(next, { replace: true })
  }

  const selectSavedPreset = (sp: SavedTestPreset) => {
    setActiveSavedId(sp.id)
    const next = new URLSearchParams(params)
    next.delete('from')
    next.delete('preset')
    setParams(next, { replace: true })
  }

  const handleDuplicateSaved = async (sp: SavedTestPreset) => {
    const now = Date.now()
    const copy: SavedTestPreset = {
      ...sp,
      id: `preset-${crypto.randomUUID()}`,
      name: `${sp.name.slice(0, 50)} (copy)`,
      createdAt: now,
      updatedAt: now,
    }
    await db.customPresets.put(copy)
    push({ tone: 'success', title: 'Preset duplicated' })
  }

  const handleDeleteSaved = async (id: string) => {
    await db.customPresets.delete(id)
    if (activeSavedId === id) setActiveSavedId(null)
    push({ tone: 'info', title: 'Preset deleted' })
  }

  // Derive genuine similar-test config from ?from=<sessionId> (#4)
  const fromConfig = useMemo(() => {
    if (!fromSession || !manifest) return null
    const qItems = fromSession.items.filter(i => i.ref.topicKey.startsWith('q-'))
    const rItems = fromSession.items.filter(i => i.ref.topicKey.startsWith('r-'))
    const qKeys = Array.from(new Set(qItems.map(i => i.ref.topicKey))).filter(k => manifest.topics.some(t => t.key === k))
    const rKeys = Array.from(new Set(rItems.map(i => i.ref.topicKey))).filter(k => manifest.topics.some(t => t.key === k))
    const levels = Array.from(new Set(fromSession.items.map(i => i.ref.difficulty))) as Difficulty[]
    const origDuration =
      fromSession.deadlineAt !== null
        ? Math.max(1, Math.min(240, Math.round((fromSession.deadlineAt - fromSession.startedAt) / 60_000)))
        : Math.max(5, Math.min(240, fromSession.items.length))
    return {
      title: `Similar · ${fromSession.label}`,
      quantCount: qItems.length,
      reasonCount: rItems.length,
      quantKeys: qKeys.length > 0 ? qKeys : undefined,
      reasonKeys: rKeys.length > 0 ? rKeys : undefined,
      levels: levels.length > 0 ? levels : (['easy', 'medium'] as Difficulty[]),
      durationMinutes: origDuration,
      penaltyText: (fromSession.penaltyHundredths / 100).toFixed(2),
      shuffle: true,
      preferUnattempted: true,
    }
  }, [fromSession, manifest])

  const preset = BUILDER_PRESETS.find(p => p.id === presetId) ?? BUILDER_PRESETS[0]!
  const activeSaved = activeSavedId ? savedPresets.find(s => s.id === activeSavedId) ?? null : null

  const weakInfo = useMemo(() => {
    if (!manifest) {
      return { quantKeys: undefined, reasonKeys: undefined, levels: ['easy', 'medium', 'hard'] as Difficulty[], note: null as string | null }
    }
    const prog = computeAllTimeProgress(attempts, manifest)
    const bands: { topicKey: string; level: Difficulty; n: number; frac: number }[] = []
    for (const t of manifest.topics) {
      const tp = prog.byTopic.get(t.key)
      if (!tp) continue
      for (const lv of ['easy', 'medium', 'hard'] as const) {
        const b = tp.byDifficulty[lv]
        if (b.n >= 5) bands.push({ topicKey: t.key, level: lv, n: b.n, frac: b.c / b.n })
      }
    }
    bands.sort((a, b) => a.frac - b.frac || b.n - a.n || (a.topicKey < b.topicKey ? -1 : 1))
    const top = bands.slice(0, 3)
    if (top.length === 0) {
      return {
        quantKeys: undefined,
        reasonKeys: undefined,
        levels: ['easy', 'medium', 'hard'] as Difficulty[],
        note: 'No topic band has 5+ answers yet — starting with a balanced 15-question set across all topics.',
      }
    }
    const keys = Array.from(new Set(top.map(b => b.topicKey)))
    return {
      quantKeys: keys.filter(k => k.startsWith('q-')),
      reasonKeys: keys.filter(k => k.startsWith('r-')),
      levels: Array.from(new Set(top.map(b => b.level))),
      note: `Targeting your ${top.length} lowest-scoring topic bands.`,
    }
  }, [manifest, attempts])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--ink)] tracking-tight m-0">
          Test Builder
        </h1>
        <p className="text-[14px] text-[var(--muted)] mt-1 m-0">
          Pick a practice preset, load a saved setup, or customize every detail. Company-style presets are practice simulations, not official exam patterns.
        </p>
      </div>

      {fromConfig && (
        <Banner tone="info" title="Prefilled from your previous session">
          Topics, section counts, difficulty, timer, and marking match <strong>{fromSession?.label}</strong>. Fresh unattempted questions are prioritized by default.
        </Banner>
      )}

      {/* Built-in Presets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3" role="group" aria-label="Built-in test presets">
        {BUILDER_PRESETS.map(p => {
          const isActive = !fromConfig && !activeSaved && presetId === p.id
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => selectPreset(p.id)}
              className={`surface-card p-4 text-left cursor-pointer transition-colors ${
                isActive
                  ? '!border-2 !border-[var(--action)] bg-[var(--action-soft)]/50'
                  : 'hover:border-[var(--line-strong)]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[14px] font-bold text-[var(--ink)] leading-snug">{p.label}</span>
                <span className="text-[12px] font-medium text-[var(--muted)] shrink-0">
                  {p.category === 'training' ? 'Simulation' : 'Skill'}
                </span>
              </div>
              <div className="text-[13px] text-[var(--action)] mt-1">{p.note}</div>
              <div className="text-[13px] text-[var(--muted)] mt-1.5 tabular-nums">
                {p.id === 'weak'
                  ? '15 combined'
                  : `${p.quantCount > 0 ? `${p.quantCount} Q` : ''}${p.quantCount > 0 && p.reasonCount > 0 ? ' / ' : ''}${p.reasonCount > 0 ? `${p.reasonCount} R` : ''}`}
                {' · '}{p.durationMinutes} min · {p.penaltyText === '0.00' ? 'No neg.' : `−${p.penaltyText}`}
              </div>
            </button>
          )
        })}
      </div>

      {/* User Saved Presets */}
      {savedPresets.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-[14px] font-bold text-[var(--ink)] m-0">Your saved presets</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {savedPresets.map(sp => {
              const isActive = !fromConfig && activeSavedId === sp.id
              return (
                <div
                  key={sp.id}
                  className={`surface-card p-4 flex items-start justify-between gap-2 ${
                    isActive ? '!border-2 !border-[var(--action)] bg-[var(--action-soft)]/40' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectSavedPreset(sp)}
                    aria-pressed={isActive}
                    className="text-left flex-1 min-w-0 bg-transparent border-0 p-0 cursor-pointer"
                  >
                    <div className="text-[14px] font-bold text-[var(--ink)]">{sp.name}</div>
                    <div className="text-[13px] text-[var(--muted)] tabular-nums mt-0.5">
                      {sp.quantCount} Q / {sp.reasonCount} R · {sp.durationMinutes} min ·{' '}
                      {sp.penaltyText === '0.00' ? 'No neg.' : `−${sp.penaltyText}`}
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDuplicateSaved(sp)}
                      aria-label={`Duplicate ${sp.name}`}
                      className="p-2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-alt)] text-[var(--muted)] cursor-pointer"
                    >
                      <Copy size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSaved(sp.id)}
                      aria-label={`Delete ${sp.name}`}
                      className="p-2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--danger-bg)] text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {!fromConfig && !activeSaved && presetId === 'weak' && weakInfo.note && <Banner tone="info">{weakInfo.note}</Banner>}
      {loading && !manifest && <SkeletonCard lines={6} />}
      {error && !manifest && <Banner tone="danger">{error}</Banner>}

      {manifest && (
        <TestForm
          key={
            fromConfig
              ? `from-${fromSessionId}`
              : activeSaved
                ? `saved-${activeSaved.id}-${activeSaved.updatedAt}`
                : `${presetId}-${presetId === 'weak' ? (weakInfo.quantKeys?.length ?? 0) : 0}`
          }
          manifest={manifest}
          mode="custom"
          title={fromConfig ? fromConfig.title : activeSaved ? activeSaved.name : preset.label}
          initialQuantCount={fromConfig ? fromConfig.quantCount : activeSaved ? activeSaved.quantCount : preset.quantCount}
          initialReasonCount={fromConfig ? fromConfig.reasonCount : activeSaved ? activeSaved.reasonCount : preset.reasonCount}
          initialQuantKeys={
            fromConfig
              ? fromConfig.quantKeys
              : activeSaved
                ? activeSaved.quantKeys
                : presetId === 'weak'
                  ? weakInfo.quantKeys
                  : undefined
          }
          initialReasonKeys={
            fromConfig
              ? fromConfig.reasonKeys
              : activeSaved
                ? activeSaved.reasonKeys
                : presetId === 'weak'
                  ? weakInfo.reasonKeys
                  : undefined
          }
          initialLevels={fromConfig ? fromConfig.levels : activeSaved ? activeSaved.levels : presetId === 'weak' ? weakInfo.levels : preset.levels}
          initialDuration={fromConfig ? fromConfig.durationMinutes : activeSaved ? activeSaved.durationMinutes : preset.durationMinutes}
          initialPenalty={fromConfig ? fromConfig.penaltyText : activeSaved ? activeSaved.penaltyText : preset.penaltyText}
          initialPreferUnattempted={fromConfig ? fromConfig.preferUnattempted : activeSaved ? activeSaved.preferUnattempted : false}
          combinedTarget={!fromConfig && !activeSaved && presetId === 'weak' ? 15 : null}
          allowSavePreset
        />
      )}
    </div>
  )
}
