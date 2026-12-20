import { describe, expect, it } from 'vitest'
import type { AttemptRecord, Manifest, Mode, WrongQueueItem } from '../src/domain/models.ts'
import { DEFAULT_PROFILE } from '../src/store/profile.ts'
import { MAX_PRACTICE_CHUNK, resolveDailyPlan } from '../src/features/dashboard/recommendations.ts'
import { localDay } from '../src/utils/dates.ts'

const sha = 'a'.repeat(64)
const manifestVer = 'b'.repeat(64)

function makeManifest(counts = { q1: 100, q2: 100, r1: 100 }): Manifest {
  const mkFiles = (count: number) => [
    { difficulty: 'easy' as const, path: 'e.json', sha256: sha, count, subtopics: [['Core', count] as [string, number]] },
    { difficulty: 'medium' as const, path: 'm.json', sha256: sha, count, subtopics: [['Core', count] as [string, number]] },
    { difficulty: 'hard' as const, path: 'h.json', sha256: sha, count, subtopics: [['Core', count] as [string, number]] },
  ]
  const quant = Array.from({ length: 16 }, (_, i) => ({
    key: i === 0 ? 'q-pct' : i === 1 ? 'q-tw' : `q-extra-${i}`,
    section: 'Quantitative Aptitude' as const,
    topic: i === 0 ? 'Percentage' : i === 1 ? 'Time & Work' : `Quant ${i + 1}`,
    folder: i === 0 ? 'Percentage' : i === 1 ? 'Time & Work' : `Quant ${i + 1}`,
    files: mkFiles(i === 0 ? counts.q1 : counts.q2),
  }))
  const reason = Array.from({ length: 12 }, (_, i) => ({
    key: i === 0 ? 'r-bs' : `r-extra-${i}`,
    section: 'Reasoning Aptitude' as const,
    topic: i === 0 ? 'Blood Relation' : `Reason ${i + 1}`,
    folder: i === 0 ? 'Blood Relation' : `Reason ${i + 1}`,
    files: mkFiles(counts.r1),
  }))
  const topics = [...quant, ...reason]
  return {
    version: manifestVer,
    total: topics.reduce((sum, t) => sum + t.files.reduce((s, f) => s + f.count, 0), 0),
    topics,
  }
}

function mkAttempt(id: string, topicKey: string, day: string, mode: Mode = 'practice', correct = true): AttemptRecord {
  return {
    sessionId: `s-${id}`,
    ordinal: 0,
    mode,
    ref: { id, topicKey, difficulty: 'easy', sha256: sha },
    subtopic: 'Core',
    choice: 0,
    correct,
    confidence: null,
    activeMs: 10_000,
    targetMs: 45_000,
    flag: correct ? 'Fast & Right' : 'Fast & Wrong/Guess',
    marksHundredths: correct ? 100 : 0,
    gradedAt: Date.now(),
    day,
  }
}

function mkDue(id: string, topicKey: string, dueAt: number): WrongQueueItem {
  return {
    ref: { id, topicKey, difficulty: 'easy', sha256: sha },
    streak: 0,
    wrongCount: 1,
    dueAt,
    lastMissedAt: dueAt - 600_000,
  }
}

describe('resolveDailyPlan regression coverage', () => {
  const nowDay1 = new Date(2026, 11, 20, 10, 0, 0).getTime()
  const day1 = localDay(nowDay1)
  const nowDay2 = new Date(2026, 11, 21, 0, 5, 0).getTime()

  it('allocates single budget strictly for goals of 1, 5, 20, and 200', () => {
    const manifest = makeManifest()
    const due = [mkDue('d1', 'q-pct', nowDay1 - 1000), mkDue('d2', 'q-pct', nowDay1 - 1000), mkDue('d3', 'q-pct', nowDay1 - 1000)]

    const g1 = resolveDailyPlan({ manifest, attempts: [], queue: due, profile: DEFAULT_PROFILE, dailyGoal: 1, now: nowDay1 })
    expect(g1.tasks.reduce((s, t) => s + t.targetCount, 0)).toBe(1)
    expect(g1.nextTask?.launchCount).toBe(1)

    const g5 = resolveDailyPlan({ manifest, attempts: [], queue: due, profile: DEFAULT_PROFILE, dailyGoal: 5, now: nowDay1 })
    expect(g5.tasks.reduce((s, t) => s + t.targetCount, 0)).toBe(5)

    const g20 = resolveDailyPlan({ manifest, attempts: [], queue: due, profile: DEFAULT_PROFILE, dailyGoal: 20, now: nowDay1 })
    expect(g20.tasks.reduce((s, t) => s + t.targetCount, 0)).toBe(20)

    const g200 = resolveDailyPlan({ manifest, attempts: [], queue: [], profile: DEFAULT_PROFILE, dailyGoal: 200, now: nowDay1 })
    const plannedTotal = g200.tasks.reduce((s, t) => s + t.targetCount, 0)
    expect(plannedTotal).toBeLessThanOrEqual(MAX_PRACTICE_CHUNK * 2)
    expect(g200.goalRemaining).toBe(200)
    expect(g200.nextTask?.overflowRemaining).toBe(200 - plannedTotal)
  })

  it('handles partial completion (4 of 7 done -> launchCount 3) and completed first task', () => {
    const manifest = makeManifest()
    const frozen = resolveDailyPlan({
      manifest,
      attempts: [],
      queue: [],
      profile: DEFAULT_PROFILE,
      dailyGoal: 12,
      now: nowDay1,
    })
    const first = frozen.tasks[0]!
    expect(first.targetCount).toBe(7)
    expect(first.topicKey).toBe('q-pct')

    // Complete 4 questions in first topic
    const partialAttempts = [1, 2, 3, 4].map(i => mkAttempt(`p${i}`, 'q-pct', day1))
    const mid = resolveDailyPlan({
      manifest,
      attempts: partialAttempts,
      queue: [],
      profile: DEFAULT_PROFILE,
      dailyGoal: 12,
      existingPlan: frozen.storedPlan,
      now: nowDay1,
    })
    expect(mid.tasks[0]!.completedCount).toBe(4)
    expect(mid.tasks[0]!.remainingCount).toBe(3)
    expect(mid.nextTask?.id).toBe(first.id)
    expect(mid.nextTask?.launchCount).toBe(3)

    // Finish all 7 in first topic -> advances to second task without swapping topic
    const doneFirstAttempts = [1, 2, 3, 4, 5, 6, 7].map(i => mkAttempt(`p${i}`, 'q-pct', day1))
    const afterFirst = resolveDailyPlan({
      manifest,
      attempts: doneFirstAttempts,
      queue: [],
      profile: DEFAULT_PROFILE,
      dailyGoal: 12,
      existingPlan: frozen.storedPlan,
      now: nowDay1,
    })
    expect(afterFirst.tasks[0]!.done).toBe(true)
    expect(afterFirst.nextTask?.id).toBe(frozen.tasks[1]!.id)
    expect(afterFirst.nextTask?.topicKey).toBe('r-bs')
  })

  it('stays stable across reloads and rolls over cleanly at midnight', () => {
    const manifest = makeManifest()
    const day1Plan = resolveDailyPlan({ manifest, attempts: [], queue: [], profile: DEFAULT_PROFILE, dailyGoal: 10, now: nowDay1 })
    const reloadAttempts = [mkAttempt('a1', 'q-pct', day1), mkAttempt('a2', 'q-pct', day1)]
    const reloaded = resolveDailyPlan({
      manifest,
      attempts: reloadAttempts,
      queue: [],
      profile: DEFAULT_PROFILE,
      dailyGoal: 10,
      existingPlan: day1Plan.storedPlan,
      now: nowDay1 + 3600_000,
    })
    expect(reloaded.tasks.map(t => t.id)).toEqual(day1Plan.tasks.map(t => t.id))

    const day2Plan = resolveDailyPlan({
      manifest,
      attempts: reloadAttempts,
      queue: [],
      profile: DEFAULT_PROFILE,
      dailyGoal: 10,
      existingPlan: day1Plan.storedPlan,
      now: nowDay2,
    })
    expect(day2Plan.day).toBe(localDay(nowDay2))
    expect(day2Plan.distinctSolvedToday).toBe(0)
    expect(day2Plan.tasks.every(t => t.completedCount === 0)).toBe(true)
  })

  it('never double-credits revision attempts against topic practice slots', () => {
    const manifest = makeManifest()
    const due = [mkDue('r1', 'q-pct', nowDay1 - 1000)]
    const initial = resolveDailyPlan({ manifest, attempts: [], queue: due, profile: DEFAULT_PROFILE, dailyGoal: 6, now: nowDay1 })
    // Solve r1 in revision mode ONLY
    const revAttempt = mkAttempt('r1', 'q-pct', day1, 'revision', true)
    const afterRev = resolveDailyPlan({
      manifest,
      attempts: [revAttempt],
      queue: [],
      profile: DEFAULT_PROFILE,
      dailyGoal: 6,
      existingPlan: initial.storedPlan,
      now: nowDay1,
    })
    const revTask = afterRev.tasks.find(t => t.kind === 'revision')!
    const pctTask = afterRev.tasks.find(t => t.topicKey === 'q-pct')!
    expect(revTask.completedCount).toBe(1)
    expect(pctTask.completedCount).toBe(0)
  })

  it('keeps overdue revision visible independently of daily goal and drops missing catalog keys', () => {
    const manifest = makeManifest({ q1: 10, q2: 10, r1: 10 })
    const initial = resolveDailyPlan({ manifest, attempts: [], queue: [], profile: DEFAULT_PROFILE, dailyGoal: 10, now: nowDay1 })
    const withRemovedKey = {
      ...initial.storedPlan,
      slots: [
        { id: 'old-removed', kind: 'new-topic' as const, topicKey: 'q-missing', difficulty: 'easy' as const, reason: 'Old', targetCount: 5, createdAt: nowDay1 },
        ...initial.storedPlan.slots,
      ],
    }
    const overdue = [mkDue('ov1', 'q-pct', nowDay1 - 100_000_000)]
    const res = resolveDailyPlan({
      manifest,
      attempts: [],
      queue: overdue,
      profile: DEFAULT_PROFILE,
      dailyGoal: 10,
      existingPlan: withRemovedKey,
      now: nowDay1,
    })
    expect(res.tasks.some(t => t.id === 'old-removed')).toBe(false)
    expect(res.dueRevisionTotal).toBe(1)
    expect(res.nextTask?.kind).toBe('revision')
  })

  it('reconciles mid-day goal reduction without erasing earned progress', () => {
    const manifest = makeManifest()
    const start = resolveDailyPlan({ manifest, attempts: [], queue: [], profile: DEFAULT_PROFILE, dailyGoal: 20, now: nowDay1 })
    const earned = [1, 2, 3, 4, 5].map(i => mkAttempt(`e${i}`, 'q-pct', day1))
    const reduced = resolveDailyPlan({
      manifest,
      attempts: earned,
      queue: [],
      profile: DEFAULT_PROFILE,
      dailyGoal: 5,
      existingPlan: start.storedPlan,
      now: nowDay1,
    })
    expect(reduced.goalMet).toBe(true)
    expect(reduced.tasks[0]!.completedCount).toBe(5)
    expect(reduced.tasks[0]!.done).toBe(true)
  })

  it('handles zero eligible questions gracefully when catalog capacity is 0', () => {
    const emptyManifest = makeManifest({ q1: 0, q2: 0, r1: 0 })
    const res = resolveDailyPlan({
      manifest: emptyManifest,
      attempts: [],
      queue: [],
      profile: DEFAULT_PROFILE,
      dailyGoal: 10,
      now: nowDay1,
    })
    expect(res.tasks).toHaveLength(0)
    expect(res.nextTask).toBeNull()
  })
})
