import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../store/db.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import { BUILDER_PRESETS, type TestPreset } from '../features/exam/presets.ts'
import { TestForm } from '../features/exam/TestForm.tsx'
import { computeAllTimeProgress } from '../features/analytics/aggregate.ts'
import { Banner, SkeletonCard } from '../components/Status.tsx'
import type { Difficulty } from '../domain/models.ts'

export default function Builder() {
  const [params, setParams] = useSearchParams()
  const { manifest, loading, error } = useCatalog()
  const attempts = useLiveQuery(() => db.attempts.toArray(), [], [])

  const urlPreset = params.get('preset')
  const validPresetId = BUILDER_PRESETS.some(p => p.id === urlPreset)
    ? (urlPreset as TestPreset['id'])
    : 'mixed-mini'

  const [presetId, setPresetId] = useState<TestPreset['id']>(validPresetId)
  useEffect(() => {
    if (urlPreset && BUILDER_PRESETS.some(p => p.id === urlPreset)) {
      setPresetId(urlPreset as TestPreset['id'])
    }
  }, [urlPreset])

  const selectPreset = (id: TestPreset['id']) => {
    setPresetId(id)
    const next = new URLSearchParams(params)
    next.set('preset', id)
    setParams(next, { replace: true })
  }

  const preset = BUILDER_PRESETS.find(p => p.id === presetId) ?? BUILDER_PRESETS[0]!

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
          Pick a practice preset or customize sections, difficulty, timer, and marking rules. Company-style presets are practice simulations, not official exam patterns.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3" role="group" aria-label="Test presets">
        {BUILDER_PRESETS.map(p => (
          <button
            key={p.id}
            type="button"
            aria-pressed={presetId === p.id}
            onClick={() => selectPreset(p.id)}
            className={`surface-card p-4 text-left cursor-pointer border-2 transition-colors ${
              presetId === p.id
                ? 'border-[var(--action)] bg-[var(--action-soft)]/50'
                : 'border-[var(--line)] hover:border-[var(--line-strong)]'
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
        ))}
      </div>

      {presetId === 'weak' && weakInfo.note && <Banner tone="info">{weakInfo.note}</Banner>}
      {loading && !manifest && <SkeletonCard lines={6} />}
      {error && !manifest && <Banner tone="danger">{error}</Banner>}

      {manifest && (
        <TestForm
          key={`${presetId}-${presetId === 'weak' ? (weakInfo.quantKeys?.length ?? 0) : 0}`}
          manifest={manifest}
          mode="custom"
          title={preset.label}
          initialQuantCount={preset.quantCount}
          initialReasonCount={preset.reasonCount}
          initialQuantKeys={presetId === 'weak' ? weakInfo.quantKeys : undefined}
          initialReasonKeys={presetId === 'weak' ? weakInfo.reasonKeys : undefined}
          initialLevels={presetId === 'weak' ? weakInfo.levels : preset.levels}
          initialDuration={preset.durationMinutes}
          initialPenalty={preset.penaltyText}
          combinedTarget={presetId === 'weak' ? 15 : null}
        />
      )}
    </div>
  )
}
