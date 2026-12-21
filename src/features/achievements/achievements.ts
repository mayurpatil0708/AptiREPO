import type { AttemptRecord, Manifest, Note, TestSession } from '../../domain/models.ts'
import { computeAllTimeProgress, computeDailyActivity } from '../analytics/aggregate.ts'

export interface Achievement {
  id: string
  title: string
  description: string
  icon: 'footprints' | 'target' | 'flame' | 'award' | 'trophy' | 'compass' | 'rotate' | 'pen'
  unlocked: boolean
  progress: number
  target: number
}

export function evaluateAchievements(
  manifest: Manifest | null,
  sessions: readonly TestSession[],
  attempts: readonly AttemptRecord[],
  notes: readonly Note[],
): Achievement[] {
  const submitted = sessions.filter(s => s.status === 'submitted')
  const practiceDone = submitted.filter(s => s.mode === 'practice' || s.mode === 'revision').length
  const mockDone = submitted.filter(s => s.mode === 'mock').length
  const revisionDone = submitted.filter(s => s.mode === 'revision').length
  const daily = computeDailyActivity(attempts)

  const distinctIds = new Set(attempts.filter(a => a.correct !== null).map(a => a.ref.id)).size
  const distinctTopics = new Set(attempts.filter(a => a.correct !== null).map(a => a.ref.topicKey)).size
  const noteCount = notes.filter(n => n.text.trim().length > 0).length

  let masteredTopics = 0
  if (manifest) {
    const prog = computeAllTimeProgress(attempts, manifest)
    for (const tp of prog.byTopic.values()) {
      if (
        tp.mastery >= 80 &&
        tp.byDifficulty.easy.n >= 20 &&
        tp.byDifficulty.medium.n >= 20 &&
        tp.byDifficulty.hard.n >= 20
      ) {
        masteredTopics++
      }
    }
  }

  const attemptsBySession = new Map<string, { total: number; right: number }>()
  for (const a of attempts) {
    if (a.correct === null) continue
    const stats = attemptsBySession.get(a.sessionId) ?? { total: 0, right: 0 }
    stats.total++
    if (a.correct) stats.right++
    attemptsBySession.set(a.sessionId, stats)
  }

  let bestAccuracy10 = 0
  for (const s of submitted) {
    const stats = attemptsBySession.get(s.id)
    if (stats && stats.total >= 10) {
      const acc = Math.round((100 * stats.right) / stats.total)
      if (acc > bestAccuracy10) bestAccuracy10 = acc
    }
  }

  return [
    {
      id: 'first-step',
      title: 'First Step',
      description: 'Complete your first practice session',
      icon: 'footprints',
      unlocked: practiceDone >= 1 || submitted.length >= 1,
      progress: Math.min(1, submitted.length),
      target: 1,
    },
    {
      id: 'century',
      title: 'Century',
      description: 'Solve 100 distinct questions',
      icon: 'target',
      unlocked: distinctIds >= 100,
      progress: Math.min(100, distinctIds),
      target: 100,
    },
    {
      id: 'consistency',
      title: 'Consistency',
      description: 'Maintain a 7-day study streak',
      icon: 'flame',
      unlocked: daily.streak >= 7,
      progress: Math.min(7, daily.streak),
      target: 7,
    },
    {
      id: 'topic-master',
      title: 'Topic Master',
      description: 'Reach 80+ mastery with 20+ solved per level in a topic',
      icon: 'award',
      unlocked: masteredTopics >= 1,
      progress: Math.min(1, masteredTopics),
      target: 1,
    },
    {
      id: 'mock-finisher',
      title: 'Mock Finisher',
      description: 'Complete a full mock examination',
      icon: 'trophy',
      unlocked: mockDone >= 1,
      progress: Math.min(1, mockDone),
      target: 1,
    },
    {
      id: 'sharp-shooter',
      title: 'Sharp Shooter',
      description: 'Score 85%+ accuracy on a 10+ question session',
      icon: 'target',
      unlocked: bestAccuracy10 >= 85,
      progress: Math.min(85, bestAccuracy10),
      target: 85,
    },
    {
      id: 'revision-champ',
      title: 'Revision Champion',
      description: 'Complete 3 revision drills of missed questions',
      icon: 'rotate',
      unlocked: revisionDone >= 3,
      progress: Math.min(3, revisionDone),
      target: 3,
    },
    {
      id: 'explorer',
      title: 'All-Rounder',
      description: 'Practice across 10 different aptitude topics',
      icon: 'compass',
      unlocked: distinctTopics >= 10,
      progress: Math.min(10, distinctTopics),
      target: 10,
    },
    {
      id: 'note-taker',
      title: 'Insight Keeper',
      description: 'Save 5 personal notes while studying',
      icon: 'pen',
      unlocked: noteCount >= 5,
      progress: Math.min(5, noteCount),
      target: 5,
    },
  ]
}
