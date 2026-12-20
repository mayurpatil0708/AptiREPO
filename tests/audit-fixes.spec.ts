import { describe, expect, it } from 'vitest'
import type { AttemptRecord, Manifest, Snapshot, WrongQueueItem } from '../src/domain/models.ts'
import { computeAllTimeProgress } from '../src/features/analytics/aggregate.ts'
import { partitionQueue } from '../src/features/revision/selectors.ts'
import { resolveDailyPlan } from '../src/features/dashboard/recommendations.ts'
import { DEFAULT_PROFILE } from '../src/store/profile.ts'

const oldSha = 'a'.repeat(64)
const newSha = 'b'.repeat(64)
const catVer = 'c'.repeat(64)

function makeManifest(): Manifest {
  const quantTopics = Array.from({ length: 16 }, (_, i) => ({
    key: `q-${String(i + 1).padStart(16, '0')}`,
    section: 'Quantitative Aptitude' as const,
    topic: `Quant ${i + 1}`,
    total: 300,
    files: (['easy', 'medium', 'hard'] as const).map(d => ({
      difficulty: d,
      path: `quant/${i}/${d}.json`,
      sha256: newSha,
      bytes: 1000,
      count: 100,
      subtopics: [[`Sub ${d}`, 100] as [string, number]],
    })),
  }))
  const reasonTopics = Array.from({ length: 12 }, (_, i) => ({
    key: `r-${String(i + 1).padStart(16, '0')}`,
    section: 'Reasoning Aptitude' as const,
    topic: `Reason ${i + 1}`,
    total: 300,
    files: (['easy', 'medium', 'hard'] as const).map(d => ({
      difficulty: d,
      path: `reason/${i}/${d}.json`,
      sha256: newSha,
      bytes: 1000,
      count: 100,
      subtopics: [[`Sub ${d}`, 100] as [string, number]],
    })),
  }))
  return { version: catVer, total: 8400, topics: [...quantTopics, ...reasonTopics] }
}

function makeAttempt(overrides: Partial<AttemptRecord> & { id: string; topicKey: string; sha256: string }): AttemptRecord {
  const { id, topicKey, sha256, ...rest } = overrides
  return {
    sessionId: 's1',
    ordinal: 0,
    mode: 'practice',
    ref: { id, topicKey, difficulty: 'easy', sha256 },
    subtopic: 'Sub easy',
    choice: 0,
    correct: true,
    confidence: 'high',
    activeMs: 10_000,
    targetMs: 45_000,
    flag: 'Fast & Right',
    marksHundredths: 100,
    gradedAt: 1_700_000_000_000,
    day: '2026-12-20',
    ...rest,
  }
}

describe('P0 digest-rotation resilience & catalog alignment', () => {
  it('retains graded progress when file sha256 rotates after explanation expansion', () => {
    const manifest = makeManifest()
    const validKey = manifest.topics[0]!.key
    const attempts: AttemptRecord[] = [
      makeAttempt({ id: 'q1', topicKey: validKey, sha256: oldSha, correct: true }),
      makeAttempt({ id: 'q2', topicKey: validKey, sha256: newSha, correct: false, flag: 'Fast & Wrong/Guess', marksHundredths: 0 }),
      makeAttempt({ id: 'q3', topicKey: 'q-9999999999999999', sha256: oldSha, correct: true }),
    ]
    const prog = computeAllTimeProgress(attempts, manifest)
    expect(prog.totalDistinct).toBe(2)
    expect(prog.byTopic.get(validKey)?.byDifficulty.easy.n).toBe(2)
    expect(prog.readinessScore).toBeGreaterThan(0)
  })

  it('keeps queue items with playable local snapshots active in due when sha256 rotates', () => {
    const manifest = makeManifest()
    const validKey = manifest.topics[0]!.key
    const now = 1_700_000_000_000
    const itemPlayable: WrongQueueItem = {
      id: 'item-1',
      ref: { id: 'item-1', topicKey: validKey, difficulty: 'easy', sha256: oldSha },
      step: 0,
      dueAt: now - 1000,
      wrongCount: 1,
      lastResult: 'wrong',
    }
    const itemOrphan: WrongQueueItem = {
      id: 'item-2',
      ref: { id: 'item-2', topicKey: validKey, difficulty: 'easy', sha256: oldSha },
      step: 0,
      dueAt: now - 1000,
      wrongCount: 1,
      lastResult: 'wrong',
    }
    const snap: Snapshot = {
      ref: itemPlayable.ref,
      row: {
        id: 'item-1',
        section: 'Quantitative Aptitude',
        topic: 'Quant 1',
        difficulty: 'easy',
        subtopic: 'Sub easy',
        question: 'Saved Q?',
        options: ['A', 'B', 'C', 'D'],
        answer: 'A',
        answerIndex: 0,
        explanation: 'Old saved explanation.',
      },
    }
    const map = new Map<string, Snapshot>([[`${itemPlayable.ref.id}:${itemPlayable.ref.sha256}`, snap]])
    const parted = partitionQueue([itemPlayable, itemOrphan], map, manifest, now)
    expect(parted.due).toHaveLength(1)
    expect(parted.due[0]!.item.id).toBe('item-1')
    expect(parted.due[0]!.isHistorical).toBe(true)
    expect(parted.historical).toHaveLength(1)
    expect(parted.historical[0]!.item.id).toBe('item-2')
  })

  it('aligns daily plan due revision count across rotated sha256 and respects goal weights', () => {
    const manifest = makeManifest()
    const validKey = manifest.topics[0]!.key
    const now = new Date(2026, 11, 20, 10, 0).getTime()
    const queue: WrongQueueItem[] = [
      {
        id: 'rev-1',
        ref: { id: 'rev-1', topicKey: validKey, difficulty: 'easy', sha256: oldSha },
        step: 0,
        dueAt: now - 5000,
        wrongCount: 1,
        lastResult: 'wrong',
      },
    ]
    const plan = resolveDailyPlan({
      manifest,
      attempts: [],
      queue,
      profile: { ...DEFAULT_PROFILE, goal: 'product-roles' },
      dailyGoal: 20,
      now,
    })
    expect(plan.dueRevisionTotal).toBe(1)
    const quantTask = plan.tasks.find(t => t.topicKey?.startsWith('q-'))
    const reasonTask = plan.tasks.find(t => t.topicKey?.startsWith('r-'))
    expect(quantTask).toBeDefined()
    expect(reasonTask).toBeDefined()
    expect(quantTask!.targetCount).toBeGreaterThanOrEqual(reasonTask!.targetCount)
  })
})
