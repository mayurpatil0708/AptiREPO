import type {
  AttemptRecord, Band, Difficulty, Flag, ItemState, Section, WrongQueueItem
} from './models.ts'

export function bandScore({n, c, f}: Band): number {
  if (![n,c,f].every(Number.isSafeInteger) || f < 0 || f > c || c > n)
    throw new RangeError('Expected 0 ≤ f ≤ c ≤ n')
  return (80*c + 20*f) / Math.max(20, n)
}

export function mastery(b: Record<Difficulty, Band>): number {
  return .25 * bandScore(b.easy) + .35 * bandScore(b.medium) + .40 * bandScore(b.hard)
}

export function readiness(bySection: Record<Section, number[]>): number {
  function mean(values: number[], len: number) {
    if (values.length !== len || Array.from(values).some(x => !Number.isFinite(x) || x < 0 || x > 100))
      throw new RangeError('Include every topic, even unstarted topics with a score of zero')
    return values.reduce((a,x) => a+x, 0) / len
  }
  return (mean(bySection['Quantitative Aptitude'],16) + mean(bySection['Reasoning Aptitude'],12)) / 2
}

export function readinessFlexible(bySection: Record<Section, number[]>): number {
  function meanFlexible(values: number[]): number | null {
    if (values.length === 0) return null
    if (Array.from(values).some(x => !Number.isFinite(x) || x < 0 || x > 100)) {
      throw new RangeError('Section readiness values must be finite numbers in [0, 100]')
    }
    return values.reduce((a, x) => a + x, 0) / values.length
  }
  const quant = meanFlexible(bySection['Quantitative Aptitude'])
  const reason = meanFlexible(bySection['Reasoning Aptitude'])
  if (quant !== null && reason !== null) return (quant + reason) / 2
  if (quant !== null) return quant
  if (reason !== null) return reason
  return 0
}

export function flag(correct: boolean | null, ms: number, target: number): Flag | null {
  if (!Number.isFinite(ms) || ms < 0 || !Number.isFinite(target) || target <= 0)
    throw new RangeError('Invalid time')
  if (correct === null) return null
  if (correct) return ms <= target ? 'Fast & Right' : 'Slow & Right'
  return ms <= target ? 'Fast & Wrong/Guess' : 'Slow & Wrong'
}

export function marks(correct: boolean | null, penalty: number): number {
  if (!Number.isSafeInteger(penalty) || penalty < 0 || penalty > 100)
    throw new RangeError('Penalty must be 0–100 hundredths')
  return correct === null ? 0 : correct ? 100 : penalty === 0 ? 0 : -penalty
}

export function palette(s: Pick<ItemState,'choice'|'visited'|'marked'>) {
  if (s.marked) return s.choice === null ? 'Marked for review' : 'Answered & marked'
  if (s.choice !== null) return 'Answered'
  return s.visited ? 'Visited, unanswered' : 'Not visited'
}

// Call exactly once per newly committed attempt in the same database transaction.
// An undefined return means the key should be absent.
export function requeue(q: WrongQueueItem | undefined,
  a: Pick<AttemptRecord, 'ref'|'gradedAt'|'mode'|'correct'>): WrongQueueItem | undefined {
  if (q && q.ref.id !== a.ref.id) throw new Error('Mismatched question')
  const now = a.gradedAt
  if (a.correct === false) return {
    ref: a.ref, streak: 0, dueAt: now + 600_000, lastMissAt: now, lastChangeAt: now
  }
  if (!q || a.correct === null || a.mode !== 'revision' || now < q.dueAt ||
      q.ref.sha256 !== a.ref.sha256) return q
  if (q.streak === 3) return undefined
  const days = [1, 3, 7] as const
  return {...q, streak: (q.streak+1) as 1|2|3, lastChangeAt: now,
    dueAt: now + days[q.streak]*86_400_000}
}

// One seat per eligible pool per pass in the caller's stable priority order.
export function allocate(capacity: number[], wanted: number): number[] {
  if (!Number.isSafeInteger(wanted) || wanted < 1 || wanted > 200 ||
      Array.from(capacity).some(n => !Number.isSafeInteger(n) || n < 0 || n > 100) ||
      capacity.reduce((a,x) => a+x,0) < wanted) throw new RangeError('Infeasible selection')
  const out = capacity.map(() => 0)
  while (wanted) {
    for (const [i, limit] of capacity.entries()) {
      const current = out[i]!
      if (current < limit) {
        out[i] = current+1
        if (--wanted === 0) break
      }
    }
  }
  return out
}
