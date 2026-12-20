import type { AttemptRecord, Difficulty, Manifest, TopicEntry, WrongQueueItem } from '../../domain/models.ts'
import type { DailyPlanKind, PersistedPlanSlot, StoredDailyPlan, StudentProfile } from '../../domain/extended.ts'
import { computeAllTimeProgress } from '../analytics/aggregate.ts'
import { localDay } from '../../utils/dates.ts'

export const MAX_PRACTICE_CHUNK = 20

export interface ResolvedPlanTask {
  id: string
  kind: DailyPlanKind
  title: string
  reason: string
  targetCount: number
  completedCount: number
  remainingCount: number
  availableCount: number
  launchCount: number
  topicKey?: string
  topicName?: string
  difficulty?: Difficulty
  done: boolean
  eligible: boolean
  optional: boolean
  overflowRemaining?: number
}

export interface DailyPlanResult {
  day: string
  dailyGoal: number
  distinctSolvedToday: number
  goalRemaining: number
  goalMet: boolean
  dueRevisionTotal: number
  tasks: ResolvedPlanTask[]
  nextTask: ResolvedPlanTask | null
  completedCheckpoints: number // 0..3 for signature HeroIllustration
  totalCheckpoints: number
  storedPlan: StoredDailyPlan
}

function topicFileCapacity(topic: TopicEntry, difficulty: Difficulty): number {
  return topic.files.find(f => f.difficulty === difficulty)?.count ?? 0
}

function topicTotalCapacity(topic: TopicEntry): number {
  return topic.files.reduce((s, f) => s + f.count, 0)
}

/**
 * Pure deterministic single-budget daily plan generator & reconciler.
 * - Never exceeds `dailyGoal` with arbitrary 5-question minimums (goal=1 yields 1 total question).
 * - Keeps selected tasks stable for the local day via `existingPlan`.
 * - Reconciles goal edits, live due revision counts, catalog changes, and midnight rollover.
 * - Prevents double credit between revision-mode attempts and practice-mode attempts.
 */
export function resolveDailyPlan(input: {
  manifest: Manifest
  attempts: readonly AttemptRecord[]
  queue: readonly WrongQueueItem[]
  profile: StudentProfile
  dailyGoal: number
  existingPlan?: StoredDailyPlan | null
  now?: number
}): DailyPlanResult {
  const now = input.now ?? Date.now()
  const today = localDay(now)
  const dailyGoal = Math.max(1, Math.min(200, Math.floor(input.dailyGoal || 20)))

  // Distinct graded IDs answered today across ALL modes
  const todayGraded = input.attempts.filter(a => a.day === today && a.correct !== null)
  const todayDistinctAll = new Set(todayGraded.map(a => a.ref.id))
  const distinctSolvedToday = todayDistinctAll.size
  const goalRemaining = Math.max(0, dailyGoal - distinctSolvedToday)
  const goalMet = distinctSolvedToday >= dailyGoal

  // Strict non-overlapping progress credit:
  // - revision attempts credit ONLY revision slot
  // - non-revision attempts credit ONLY topic practice slots (grouped by topicKey)
  const todayRevisionIds = new Set<string>()
  const todayPracticeByTopic = new Map<string, Set<string>>()
  const allTimeAttemptedByTopicDiff = new Map<string, Set<string>>()
  for (const a of input.attempts) {
    if (a.correct === null) continue
    const tdKey = `${a.ref.topicKey}:${a.ref.difficulty}`
    let tSet = allTimeAttemptedByTopicDiff.get(tdKey)
    if (!tSet) {
      tSet = new Set()
      allTimeAttemptedByTopicDiff.set(tdKey, tSet)
    }
    tSet.add(a.ref.id)
  }
  for (const a of todayGraded) {
    if (a.mode === 'revision') {
      todayRevisionIds.add(a.ref.id)
    } else {
      let set = todayPracticeByTopic.get(a.ref.topicKey)
      if (!set) {
        set = new Set()
        todayPracticeByTopic.set(a.ref.topicKey, set)
      }
      set.add(a.ref.id)
    }
  }

  // Due revision items matching CURRENT catalog topics (independent of daily goal!)
  // Keep due items whose topic still exists even if explanation edits rotated file sha256
  const validTopicKeys = new Set(input.manifest.topics.map(t => t.key))
  const eligibleDue = input.queue.filter(q => {
    if (now < q.dueAt) return false
    return validTopicKeys.has(q.ref.topicKey)
  })
  const dueRevisionTotal = eligibleDue.length

  const topicMap = new Map(input.manifest.topics.map(t => [t.key, t]))
  const prog = computeAllTimeProgress(input.attempts, input.manifest)

  // Keep existing slots if same local day & compatible catalog; drop any deleted topic keys
  const isSameDay = input.existingPlan?.day === today
  let slots: PersistedPlanSlot[] = []
  if (isSameDay && input.existingPlan) {
    slots = input.existingPlan.slots
      .filter(s => s.kind === 'revision' || (s.topicKey && topicMap.has(s.topicKey)))
      .map(s => ({ ...s }))
  }

  // Compute remaining unseen count helper for a (topic, difficulty)
  const freshAvailable = (topicKey: string, difficulty: Difficulty): number => {
    const topic = topicMap.get(topicKey)
    if (!topic) return 0
    const cap = topicFileCapacity(topic, difficulty)
    const attempted = allTimeAttemptedByTopicDiff.get(`${topicKey}:${difficulty}`)?.size ?? 0
    return Math.max(0, cap - attempted)
  }

  const pickCandidateTopic = (
    section: TopicEntry['section'],
    usedKeys: Set<string>,
    preferredDiff: Difficulty,
  ): { topic: TopicEntry; difficulty: Difficulty; reason: string } | null => {
    const candidates = input.manifest.topics
      .filter(t => t.section === section && !usedKeys.has(t.key))
      .map(t => {
        const tp = prog.byTopic.get(t.key)
        const solvedTotal = tp ? tp.byDifficulty.easy.n + tp.byDifficulty.medium.n + tp.byDifficulty.hard.n : 0
        const totalCap = topicTotalCapacity(t)
        const diffCandidates: Difficulty[] = ([preferredDiff, 'easy', 'medium', 'hard'] as Difficulty[]).filter(
          (v, idx, arr) => arr.indexOf(v) === idx,
        )
        const chosenDiff = diffCandidates.find(d => freshAvailable(t.key, d) > 0) ?? preferredDiff
        const avail = freshAvailable(t.key, chosenDiff)
        return { t, solvedTotal, totalCap, mastery: tp?.mastery ?? 0, chosenDiff, avail }
      })
      .filter(x => x.avail > 0)
      .sort((a, b) => a.solvedTotal - b.solvedTotal || a.mastery - b.mastery)

    const picked = candidates[0]
    if (!picked) return null
    const reason =
      picked.solvedTotal === 0
        ? `Unstarted ${section === 'Quantitative Aptitude' ? 'Quantitative' : 'Reasoning'} topic.`
        : `${picked.solvedTotal} of ${picked.totalCap} solved so far.`
    return { topic: picked.t, difficulty: picked.chosenDiff, reason }
  }

  // If no slots exist yet (first visit of the day or midnight rollover), build stable day slots
  if (slots.length === 0) {
    const usedKeys = new Set<string>()
    let budgetLeft = dailyGoal

    // Use student's preparation goal to influence topic-vs-revision emphasis deterministically
    const revWeight =
      input.profile.goal === 'cdac-campus' ? 0.4
      : input.profile.goal === 'speed-accuracy' ? 0.3
      : 0.35
    // 1. Revision slot if due items exist (capped to daily budget so goal=1 never exceeds 1!)
    if (dueRevisionTotal > 0 && budgetLeft > 0) {
      const revShare =
        dailyGoal === 1
          ? 1
          : Math.min(dueRevisionTotal, Math.max(1, Math.min(MAX_PRACTICE_CHUNK, Math.ceil(dailyGoal * revWeight))))
      const target = Math.min(revShare, budgetLeft)
      if (target > 0) {
        slots.push({
          id: `rev-${today}`,
          kind: 'revision',
          reason: `${dueRevisionTotal} missed ${dueRevisionTotal === 1 ? 'item is' : 'items are'} due for review.`,
          targetCount: target,
          createdAt: now,
        })
        budgetLeft -= target
      }
    }

    // 2. Weak topic slot if budget remains and a weak topic exists
    if (budgetLeft > 0 && prog.weakTopics.length > 0) {
      const w = prog.weakTopics[0]!
      const topic = topicMap.get(w.topicKey)
      if (topic) {
        const diff = input.profile.preferredDifficulty
        const avail = freshAvailable(topic.key, diff) > 0
          ? diff
          : (['easy', 'medium', 'hard'] as Difficulty[]).find(d => freshAvailable(topic.key, d) > 0)
        if (avail) {
          const share = Math.min(budgetLeft, MAX_PRACTICE_CHUNK, Math.max(1, Math.ceil(dailyGoal * 0.4)))
          const target = Math.min(share, freshAvailable(topic.key, avail))
          if (target > 0) {
            slots.push({
              id: `weak-${today}-${topic.key}`,
              kind: 'weak-topic',
              topicKey: topic.key,
              difficulty: avail,
              reason: `Mastery is ${Math.round(w.mastery)}% across ${w.n} solved — focused practice lifts it fastest.`,
              targetCount: target,
              createdAt: now,
            })
            usedKeys.add(topic.key)
            budgetLeft -= target
          }
        }
      }
    }

    // 3. Balanced Quantitative & Reasoning slots weighted by preparation goal
    const quantWeight =
      input.profile.goal === 'product-roles' ? 0.65
      : input.profile.goal === 'service-it' ? 0.5
      : 0.55
    if (budgetLeft > 0) {
      const qPick = pickCandidateTopic('Quantitative Aptitude', usedKeys, input.profile.preferredDifficulty)
      if (qPick) {
        const half = budgetLeft <= 2 ? budgetLeft : Math.min(MAX_PRACTICE_CHUNK, Math.ceil(budgetLeft * quantWeight))
        const target = Math.min(half, freshAvailable(qPick.topic.key, qPick.difficulty))
        if (target > 0) {
          slots.push({
            id: `q-${today}-${qPick.topic.key}`,
            kind: 'new-topic',
            topicKey: qPick.topic.key,
            difficulty: qPick.difficulty,
            reason: qPick.reason,
            targetCount: target,
            createdAt: now,
          })
          usedKeys.add(qPick.topic.key)
          budgetLeft -= target
        }
      }
    }

    if (budgetLeft > 0) {
      const rPick = pickCandidateTopic('Reasoning Aptitude', usedKeys, input.profile.preferredDifficulty)
      if (rPick) {
        const target = Math.min(budgetLeft, MAX_PRACTICE_CHUNK, freshAvailable(rPick.topic.key, rPick.difficulty))
        if (target > 0) {
          slots.push({
            id: `r-${today}-${rPick.topic.key}`,
            kind: 'new-topic',
            topicKey: rPick.topic.key,
            difficulty: rPick.difficulty,
            reason: rPick.reason,
            targetCount: target,
            createdAt: now,
          })
          usedKeys.add(rPick.topic.key)
          budgetLeft -= target
        }
      }
    }

    // If goal > chunked slots (e.g., 200), keep slots focused on first manageable batch —
    // remaining work is surfaced honestly via `goalRemaining` and `overflowRemaining`.
  } else if (input.existingPlan && input.existingPlan.goalAtFreeze !== dailyGoal) {
    // Reconcile a mid-day goal edit while preserving completed work!
    const doneSoFar = (s: PersistedPlanSlot): number => {
      if (s.kind === 'revision') return todayRevisionIds.size
      return s.topicKey ? (todayPracticeByTopic.get(s.topicKey)?.size ?? 0) : 0
    }
    let rem = goalRemaining
    slots = slots.map(s => {
      const completed = doneSoFar(s)
      if (completed >= s.targetCount && rem === 0) return s
      if (rem <= 0) {
        // Keep completed rows as earned, shrink unfinished targets down to completed
        return { ...s, targetCount: Math.min(s.targetCount, completed) }
      }
      const nextTarget = completed + Math.min(Math.max(0, s.targetCount - completed), rem)
      // If user increased the goal, allow the last unfinished slot to grow up to chunk size
      rem -= Math.max(0, nextTarget - completed)
      return { ...s, targetCount: Math.max(completed, nextTarget) }
    })
    if (rem > 0) {
      const last = slots[slots.length - 1]
      if (last && last.kind !== 'revision' && last.topicKey && last.difficulty) {
        const cap = freshAvailable(last.topicKey, last.difficulty) + doneSoFar(last)
        const room = Math.max(0, Math.min(MAX_PRACTICE_CHUNK, cap) - last.targetCount)
        if (room > 0) {
          last.targetCount += Math.min(room, rem)
        }
      } else if (slots.length === 0) {
        const usedKeys = new Set<string>()
        const qPick = pickCandidateTopic('Quantitative Aptitude', usedKeys, input.profile.preferredDifficulty)
        if (qPick) {
          slots.push({
            id: `q-${today}-${qPick.topic.key}`,
            kind: 'new-topic',
            topicKey: qPick.topic.key,
            difficulty: qPick.difficulty,
            reason: qPick.reason,
            targetCount: Math.min(rem, MAX_PRACTICE_CHUNK, freshAvailable(qPick.topic.key, qPick.difficulty)),
            createdAt: now,
          })
        }
      }
    }
  }

  // Ensure if a student STILL has due revision items today (independent of daily goal!)
  // and no revision slot exists yet, surface revision honestly as its own task when not finished.
  const hasRevSlot = slots.some(s => s.kind === 'revision')
  const tasks: ResolvedPlanTask[] = []

  // Show slots with positive target OR already earned progress
  for (const s of slots) {
    if (s.kind === 'revision') {
      const completed = todayRevisionIds.size
      const target = Math.max(completed > 0 ? Math.min(s.targetCount, completed) : s.targetCount, 0)
      if (target === 0 && dueRevisionTotal === 0) continue
      const remaining = Math.max(0, target - completed)
      const launchCount = Math.min(remaining, dueRevisionTotal)
      const done = remaining === 0 || (completed > 0 && dueRevisionTotal === 0)
      tasks.push({
        id: s.id,
        kind: 'revision',
        title: done
          ? `Revised ${completed} missed ${completed === 1 ? 'question' : 'questions'}`
          : remaining < target && completed > 0
            ? `Revise ${launchCount} more missed ${launchCount === 1 ? 'question' : 'questions'}`
            : `Revise ${Math.max(launchCount, remaining)} missed ${Math.max(launchCount, remaining) === 1 ? 'question' : 'questions'}`,
        reason: done
          ? 'Revision goal completed for today.'
          : `${dueRevisionTotal} due now in spaced repetition.`,
        targetCount: target,
        completedCount: Math.min(target, completed),
        remainingCount: remaining,
        availableCount: dueRevisionTotal,
        launchCount,
        done,
        eligible: dueRevisionTotal > 0 && remaining > 0,
        optional: false,
      })
    } else if (s.topicKey && s.difficulty) {
      const topic = topicMap.get(s.topicKey)
      if (!topic || s.targetCount <= 0) continue
      const completed = todayPracticeByTopic.get(s.topicKey)?.size ?? 0
      const remaining = Math.max(0, s.targetCount - completed)
      const avail = freshAvailable(topic.key, s.difficulty)
      const totalCap = topicFileCapacity(topic, s.difficulty)
      const usableAvail = avail > 0 ? avail : totalCap
      const launchCount = Math.min(remaining, usableAvail)
      const done = remaining === 0
      tasks.push({
        id: s.id,
        kind: s.kind,
        title: done
          ? `${topic.topic} (${completed}/${s.targetCount})`
          : completed > 0
            ? `Solve ${remaining} more ${topic.topic}`
            : `Solve ${s.targetCount} ${topic.topic}`,
        reason: done
          ? 'Completed for today.'
          : avail === 0
            ? `All ${totalCap} ${s.difficulty} questions seen — launches a quick review.`
            : s.reason,
        targetCount: s.targetCount,
        completedCount: Math.min(s.targetCount, completed),
        remainingCount: remaining,
        availableCount: usableAvail,
        launchCount,
        topicKey: topic.key,
        topicName: topic.topic,
        difficulty: s.difficulty,
        done,
        eligible: remaining > 0 && usableAvail > 0,
        optional: false,
      })
    }
  }

  // Independent due revision visibility if not already in slots (e.g., missed a question mid-day)
  if (!hasRevSlot && dueRevisionTotal > 0) {
    tasks.unshift({
      id: `rev-live-${today}`,
      kind: 'revision',
      title: `Revise ${dueRevisionTotal} due ${dueRevisionTotal === 1 ? 'question' : 'questions'}`,
      reason: 'Scheduled independently of your daily target.',
      targetCount: dueRevisionTotal,
      completedCount: 0,
      remainingCount: dueRevisionTotal,
      availableCount: dueRevisionTotal,
      launchCount: Math.min(dueRevisionTotal, MAX_PRACTICE_CHUNK),
      done: false,
      eligible: true,
      optional: false,
    })
  }

  // Track overflow work when dailyGoal > sum of chunked tasks (e.g. goal=200)
  const plannedRemainingSum = tasks
    .filter(t => !t.optional && t.eligible)
    .reduce((sum, t) => sum + t.remainingCount, 0)
  const overflowRemaining = Math.max(0, goalRemaining - plannedRemainingSum)

  // Pick the first unfinished eligible task — priority: revision first, then practice
  const nextTask =
    tasks.find(t => t.kind === 'revision' && t.eligible && !t.done) ??
    tasks.find(t => !t.optional && t.eligible && !t.done) ??
    null

  if (nextTask && overflowRemaining > 0 && nextTask.kind !== 'revision') {
    nextTask.overflowRemaining = overflowRemaining
  }

  const requiredTasks = tasks.filter(t => !t.optional)
  const doneCheckpoints = requiredTasks.filter(t => t.done).length
  const totalCheckpoints = Math.max(1, Math.min(3, requiredTasks.length))

  return {
    day: today,
    dailyGoal,
    distinctSolvedToday,
    goalRemaining,
    goalMet,
    dueRevisionTotal,
    tasks,
    nextTask,
    completedCheckpoints: Math.min(totalCheckpoints, doneCheckpoints),
    totalCheckpoints,
    storedPlan: {
      day: today,
      catalogVersion: input.manifest.version,
      goalAtFreeze: dailyGoal,
      slots,
      updatedAt: now,
    },
  }
}
