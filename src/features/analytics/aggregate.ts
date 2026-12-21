import type {
  AttemptRecord,
  Difficulty,
  Flag,
  Manifest,
  Mode,
  Section,
  TopicProgress,
} from '../../domain/models.ts'
import { mastery, readinessFlexible } from '../../domain/rules.ts'
import { addDaysLocal, computeStreak, localDay } from '../../utils/dates.ts'

export interface AnalyticsFilter {
  windowDays: number | 'all'
  section: Section | 'all'
  topicKey: string | 'all'
  mode: Mode | 'all'
}

export function filterAttempts(
  attempts: readonly AttemptRecord[],
  manifest: Manifest,
  filter: AnalyticsFilter,
  todayStr: string = localDay(),
): AttemptRecord[] {
  const topicSection = new Map(manifest.topics.map(t => [t.key, t.section]))
  const minDay =
    filter.windowDays === 'all' ? null : addDaysLocal(todayStr, -(filter.windowDays - 1))

  return attempts.filter(a => {
    if (minDay !== null && a.day < minDay) return false
    if (filter.section !== 'all' && topicSection.get(a.ref.topicKey) !== filter.section) return false
    if (filter.topicKey !== 'all' && a.ref.topicKey !== filter.topicKey) return false
    if (filter.mode !== 'all' && a.mode !== filter.mode) return false
    return true
  })
}

export function computeSummaryStats(attempts: readonly AttemptRecord[]) {
  let correct = 0
  let wrong = 0
  let blank = 0
  let totalActiveMs = 0
  let totalTargetMs = 0
  const flags: Record<Flag, number> = {
    'Fast & Right': 0,
    'Slow & Right': 0,
    'Fast & Wrong/Guess': 0,
    'Slow & Wrong': 0,
  }
  const byDiff: Record<Difficulty, { c: number; w: number; b: number; activeMs: number; targetMs: number }> = {
    easy: { c: 0, w: 0, b: 0, activeMs: 0, targetMs: 0 },
    medium: { c: 0, w: 0, b: 0, activeMs: 0, targetMs: 0 },
    hard: { c: 0, w: 0, b: 0, activeMs: 0, targetMs: 0 },
  }

  for (const a of attempts) {
    const bd = byDiff[a.ref.difficulty]
    if (!bd) continue
    if (a.correct === null) {
      blank++
      bd.b++
    } else {
      totalActiveMs += a.activeMs
      totalTargetMs += a.targetMs
      bd.activeMs += a.activeMs
      bd.targetMs += a.targetMs
      if (a.correct) {
        correct++
        bd.c++
      } else {
        wrong++
        bd.w++
      }
      if (a.flag) flags[a.flag]++
    }
  }
  const answered = correct + wrong
  return {
    total: attempts.length,
    answered,
    correct,
    wrong,
    blank,
    accuracy: answered > 0 ? (100 * correct) / answered : null,
    avgActiveSec: answered > 0 ? totalActiveMs / answered / 1000 : null,
    avgTargetSec: answered > 0 ? totalTargetMs / answered / 1000 : null,
    flags,
    byDiff,
  }
}

export interface SubtopicHeatCell {
  topicKey: string
  topicName: string
  subtopic: string
  difficulty: Difficulty
  n: number
  c: number
  accuracy: number
}

export function computeSubtopicHeatmap(
  attempts: readonly AttemptRecord[],
  manifest: Manifest,
): SubtopicHeatCell[] {
  const topicNames = new Map(manifest.topics.map(t => [t.key, t.topic]))
  const sorted = attempts
    .filter(a => a.correct !== null)
    .sort((a, b) => {
      if (a.gradedAt !== b.gradedAt) return a.gradedAt - b.gradedAt
      if (a.sessionId !== b.sessionId) return a.sessionId < b.sessionId ? -1 : 1
      return a.ordinal - b.ordinal
    })

  const latest = new Map<string, AttemptRecord>()
  for (const a of sorted) latest.set(a.ref.id, a)

  const groups = new Map<string, { topicKey: string; subtopic: string; difficulty: Difficulty; n: number; c: number }>()
  for (const a of latest.values()) {
    const k = `${a.ref.topicKey}||${a.subtopic}||${a.ref.difficulty}`
    let g = groups.get(k)
    if (!g) {
      g = { topicKey: a.ref.topicKey, subtopic: a.subtopic, difficulty: a.ref.difficulty, n: 0, c: 0 }
      groups.set(k, g)
    }
    g.n++
    if (a.correct) g.c++
  }

  return Array.from(groups.values())
    .map(g => ({
      ...g,
      topicName: topicNames.get(g.topicKey) ?? g.topicKey,
      accuracy: (100 * g.c) / g.n,
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.n - a.n)
}

export function computeAllTimeProgress(
  attempts: readonly AttemptRecord[],
  manifest: Manifest,
): {
  byTopic: Map<string, TopicProgress>
  readinessScore: number
  totalDistinct: number
  weakTopics: { topicKey: string; topicName: string; mastery: number; n: number }[]
} {
  const validTopics = new Set(manifest.topics.map(t => t.key))
  const sorted = attempts
    .filter(a => a.correct !== null)
    .sort((a, b) => {
      if (a.gradedAt !== b.gradedAt) return a.gradedAt - b.gradedAt
      if (a.sessionId !== b.sessionId) return a.sessionId < b.sessionId ? -1 : 1
      return a.ordinal - b.ordinal
    })

  // Keep latest graded attempt per unique question ID in valid catalog topics
  // (never drop earned student progress when explanation text updates a file sha256)
  const latestById = new Map<string, AttemptRecord>()
  for (const a of sorted) {
    if (!validTopics.has(a.ref.topicKey)) continue
    latestById.set(a.ref.id, a)
  }

  const byTopic = new Map<string, TopicProgress>()
  for (const t of manifest.topics) {
    byTopic.set(t.key, {
      topicKey: t.key,
      version: manifest.version,
      byDifficulty: {
        easy: { n: 0, c: 0, f: 0 },
        medium: { n: 0, c: 0, f: 0 },
        hard: { n: 0, c: 0, f: 0 },
      },
      mastery: 0,
      lastAnsweredAt: null,
    })
  }

  for (const a of latestById.values()) {
    const tp = byTopic.get(a.ref.topicKey)
    if (!tp) continue
    const b = tp.byDifficulty[a.ref.difficulty]
    if (!b) continue
    b.n++
    if (a.correct) {
      b.c++
      if (a.activeMs <= a.targetMs) b.f++
    }
    if (tp.lastAnsweredAt === null || a.gradedAt > tp.lastAnsweredAt) {
      tp.lastAnsweredAt = a.gradedAt
    }
  }

  for (const tp of byTopic.values()) {
    tp.mastery = mastery(tp.byDifficulty)
  }

  const quantVals = manifest.topics
    .filter(t => t.section === 'Quantitative Aptitude')
    .map(t => byTopic.get(t.key)?.mastery ?? 0)
  const reasonVals = manifest.topics
    .filter(t => t.section === 'Reasoning Aptitude')
    .map(t => byTopic.get(t.key)?.mastery ?? 0)

  const readinessScore = readinessFlexible({
    'Quantitative Aptitude': quantVals,
    'Reasoning Aptitude': reasonVals,
  })

  const weakTopics = manifest.topics
    .map(t => {
      const tp = byTopic.get(t.key)!
      const n = tp.byDifficulty.easy.n + tp.byDifficulty.medium.n + tp.byDifficulty.hard.n
      const mastered =
        tp.mastery >= 80 &&
        tp.byDifficulty.easy.n >= 20 &&
        tp.byDifficulty.medium.n >= 20 &&
        tp.byDifficulty.hard.n >= 20
      return { topicKey: t.key, topicName: t.topic, mastery: tp.mastery, n, mastered }
    })
    .filter(x => x.n >= 10 && !x.mastered)
    .sort((a, b) => a.mastery - b.mastery || b.n - a.n || (a.topicKey < b.topicKey ? -1 : 1))
    .slice(0, 3)

  return {
    byTopic,
    readinessScore,
    totalDistinct: latestById.size,
    weakTopics,
  }
}

export function computeDailyActivity(attempts: readonly AttemptRecord[]): {
  countsByDay: Map<string, number>
  todayCount: number
  streak: number
} {
  const byDayIds = new Map<string, Set<string>>()
  for (const a of attempts) {
    if (a.correct === null) continue
    let s = byDayIds.get(a.day)
    if (!s) {
      s = new Set()
      byDayIds.set(a.day, s)
    }
    s.add(a.ref.id)
  }
  const countsByDay = new Map<string, number>()
  const activeDays = new Set<string>()
  for (const [day, ids] of byDayIds.entries()) {
    countsByDay.set(day, ids.size)
    if (ids.size > 0) activeDays.add(day)
  }
  const today = localDay()
  return {
    countsByDay,
    todayCount: countsByDay.get(today) ?? 0,
    streak: computeStreak(activeDays, today),
  }
}
