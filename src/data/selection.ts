import type {
  Difficulty,
  FileEntry,
  Manifest,
  Pool,
  Question,
  Section,
  Snapshot,
  TopicEntry,
} from '../domain/models.ts'
import { allocate } from '../domain/rules.ts'
import { shuffleCopy } from '../utils/shuffle.ts'
import { loadFilesBounded } from './catalog.ts'

export const DIFFICULTY_ORDER: readonly Difficulty[] = ['easy', 'medium', 'hard']

export interface PoolCandidate {
  topicKey: string
  section: Section
  topic: TopicEntry
  file: FileEntry
  difficulty: Difficulty
  subtopics: string[]
  capacity: number
}

export function computePoolCapacity(file: FileEntry, subtopics: readonly string[]): number {
  if (subtopics.length === 0) return file.count
  const wanted = new Set(subtopics)
  let total = 0
  for (const [label, count] of file.subtopics) {
    if (wanted.has(label)) total += count
  }
  return total
}

/**
 * Order pools by difficulty round, rotating starting difficulty across topics:
 * A-E, B-M, C-H, A-M, B-H, C-E, A-H, B-E, C-M (skipping excluded levels).
 */
export function orderPoolsForAllocation(
  candidates: readonly PoolCandidate[],
  rotateStart: number = 0,
): PoolCandidate[] {
  if (candidates.length === 0) return []
  const topicOrder: string[] = []
  const byKey = new Map<string, Map<Difficulty, PoolCandidate>>()
  for (const c of candidates) {
    if (!byKey.has(c.topicKey)) {
      byKey.set(c.topicKey, new Map())
      topicOrder.push(c.topicKey)
    }
    byKey.get(c.topicKey)!.set(c.difficulty, c)
  }
  const activeLevels = DIFFICULTY_ORDER.filter(lv => candidates.some(c => c.difficulty === lv))
  if (activeLevels.length === 0) return []

  const safeRotate = Number.isFinite(rotateStart) ? Math.trunc(rotateStart) : 0
  const offset = ((safeRotate % topicOrder.length) + topicOrder.length) % topicOrder.length
  const shiftedTopics = offset > 0
    ? topicOrder.map((_, i) => topicOrder[(i + offset) % topicOrder.length]!)
    : topicOrder

  const out: PoolCandidate[] = []
  for (let round = 0; round < activeLevels.length; round++) {
    for (let ti = 0; ti < shiftedTopics.length; ti++) {
      const tk = shiftedTopics[ti]!
      const lv = activeLevels[(ti + round) % activeLevels.length]!
      const pool = byKey.get(tk)?.get(lv)
      if (pool && pool.capacity > 0) out.push(pool)
    }
  }
  return out
}

export function buildPoolCandidates(
  manifest: Manifest,
  topicKeys: readonly string[],
  levels: readonly Difficulty[],
  subtopicsByTopic?: Record<string, string[]>,
): PoolCandidate[] {
  const levelSet = new Set(levels)
  const keySet = new Set(topicKeys)
  const out: PoolCandidate[] = []
  for (const t of manifest.topics) {
    if (!keySet.has(t.key)) continue
    const subs = Array.from(new Set(subtopicsByTopic?.[t.key] ?? []))
    for (const f of t.files) {
      if (!levelSet.has(f.difficulty)) continue
      const cap = computePoolCapacity(f, subs)
      if (cap > 0) {
        out.push({
          topicKey: t.key,
          section: t.section,
          topic: t,
          file: f,
          difficulty: f.difficulty,
          subtopics: subs,
          capacity: cap,
        })
      }
    }
  }
  return out
}

export function resolvePools(
  orderedCandidates: readonly PoolCandidate[],
  wanted: number,
): Pool[] {
  const eligible = orderedCandidates.filter(c => c.capacity > 0)
  const capacities = eligible.map(c => c.capacity)
  const quotas = allocate(capacities, wanted)
  const out: Pool[] = []
  for (let i = 0; i < eligible.length; i++) {
    const q = quotas[i]!
    if (q > 0) {
      const c = eligible[i]!
      out.push({
        topicKey: c.topicKey,
        difficulty: c.difficulty,
        subtopics: c.subtopics.slice(),
        count: q,
      })
    }
  }
  return out
}

export async function sampleSnapshotsFromPools(
  manifest: Manifest,
  pools: readonly Pool[],
  shuffle: boolean,
  groupBySection: boolean,
  rng: () => number = Math.random,
): Promise<Snapshot[]> {
  const requests = pools
    .filter(p => p.count > 0)
    .map(p => {
      const topic = manifest.topics.find(t => t.key === p.topicKey)
      if (!topic) throw new Error(`Unknown topic ${p.topicKey}`)
      return { topic, difficulty: p.difficulty }
    })

  const loaded = await loadFilesBounded(manifest, requests, 4)
  const seenIds = new Set<string>()
  const picked: Snapshot[] = []

  for (const pool of pools) {
    if (pool.count <= 0) continue
    const topic = manifest.topics.find(t => t.key === pool.topicKey)
    const file = topic?.files.find(f => f.difficulty === pool.difficulty)
    if (!topic || !file) throw new Error('Pool metadata mismatch with catalog')
    const rows = loaded.get(`${pool.topicKey}:${pool.difficulty}`)
    if (!rows) throw new Error(`Missing loaded data for ${topic.topic} (${pool.difficulty})`)
    const subSet = pool.subtopics.length > 0 ? new Set(pool.subtopics) : null
    const eligible = subSet ? rows.filter(r => subSet.has(r.subtopic)) : rows
    if (eligible.length < pool.count) {
      throw new Error(
        `Insufficient questions in ${topic.topic} (${pool.difficulty}): requested ${pool.count}, found ${eligible.length}`,
      )
    }
    const ordered = shuffle ? shuffleCopy(eligible, rng) : eligible
    let added = 0
    for (const row of ordered) {
      if (added >= pool.count) break
      if (seenIds.has(row.id)) continue
      seenIds.add(row.id)
      added++
      const cloned: Question = {
        ...row,
        options: [row.options[0], row.options[1], row.options[2], row.options[3]],
      }
      picked.push({
        ref: {
          id: row.id,
          topicKey: pool.topicKey,
          difficulty: row.difficulty,
          sha256: file.sha256,
        },
        row: cloned,
      })
    }
    if (added < pool.count) {
      throw new Error(
        `Insufficient unique questions in ${topic.topic} (${pool.difficulty}): requested ${pool.count}, found ${added}`,
      )
    }
  }

  if (groupBySection) {
    const quant = picked.filter(s => s.row.section === 'Quantitative Aptitude')
    const reason = picked.filter(s => s.row.section === 'Reasoning Aptitude')
    return [
      ...(shuffle ? shuffleCopy(quant, rng) : quant),
      ...(shuffle ? shuffleCopy(reason, rng) : reason),
    ]
  }
  return shuffle ? shuffleCopy(picked, rng) : picked
}
