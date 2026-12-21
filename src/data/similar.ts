import type { Difficulty, Manifest, Snapshot } from '../domain/models.ts'
import { loadTopicFile } from './catalog.ts'
import { shuffleCopy } from '../utils/shuffle.ts'

export interface SimilarSearchResult {
  scope: 'exact-subtopic' | 'none'
  availableExact: number
  availableBroaderTopic: number
  snapshots: Snapshot[]
  topicName: string
  subtopic: string
  difficulty: Difficulty
}

/**
 * Find up to `limit` (default 3) fresh questions matching the EXACT same
 * topicKey, difficulty, and subtopic as the reviewed question, excluding the
 * original ID and any caller-supplied excluded IDs. Never silently widens scope.
 */
export async function findSimilarQuestions(
  manifest: Manifest,
  source: Snapshot,
  excludeIds: ReadonlySet<string> = new Set(),
  limit: number = 3,
): Promise<SimilarSearchResult> {
  const topic = manifest.topics.find(t => t.key === source.ref.topicKey)
  if (!topic) {
    return {
      scope: 'none',
      availableExact: 0,
      availableBroaderTopic: 0,
      snapshots: [],
      topicName: source.row.topic,
      subtopic: source.row.subtopic,
      difficulty: source.ref.difficulty,
    }
  }
  const file = topic.files.find(f => f.difficulty === source.ref.difficulty)
  if (!file) {
    return {
      scope: 'none',
      availableExact: 0,
      availableBroaderTopic: 0,
      snapshots: [],
      topicName: topic.topic,
      subtopic: source.row.subtopic,
      difficulty: source.ref.difficulty,
    }
  }

  const rows = await loadTopicFile(manifest, topic, source.ref.difficulty)
  const blocked = new Set(excludeIds)
  blocked.add(source.ref.id)

  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 3
  const seen = new Set<string>()
  const seenBroader = new Set<string>()
  const exactMatches = rows.filter(r => {
    if (blocked.has(r.id)) return false
    seenBroader.add(r.id)
    if (seen.has(r.id)) return false
    if (r.subtopic !== source.row.subtopic) return false
    seen.add(r.id)
    return true
  })

  const broaderCount = seenBroader.size
  if (exactMatches.length === 0) {
    return {
      scope: 'none',
      availableExact: 0,
      availableBroaderTopic: broaderCount,
      snapshots: [],
      topicName: topic.topic,
      subtopic: source.row.subtopic,
      difficulty: source.ref.difficulty,
    }
  }

  const picked =
    safeLimit === 0
      ? []
      : shuffleCopy(exactMatches).slice(0, Math.min(safeLimit, exactMatches.length))
  return {
    scope: 'exact-subtopic',
    availableExact: exactMatches.length,
    availableBroaderTopic: broaderCount,
    snapshots: picked.map(row => ({
      ref: {
        id: row.id,
        topicKey: topic.key,
        difficulty: source.ref.difficulty,
        sha256: file.sha256,
      },
      row: {
        ...row,
        options: [row.options[0], row.options[1], row.options[2], row.options[3]],
      },
    })),
    topicName: topic.topic,
    subtopic: source.row.subtopic,
    difficulty: source.ref.difficulty,
  }
}

/**
 * Explicit broader-topic fetch when exact subtopic has zero fresh questions.
 * Only called after the student explicitly chooses the broader option.
 */
export async function findBroaderTopicQuestions(
  manifest: Manifest,
  source: Snapshot,
  excludeIds: ReadonlySet<string> = new Set(),
  limit: number = 3,
): Promise<Snapshot[]> {
  const topic = manifest.topics.find(t => t.key === source.ref.topicKey)
  const file = topic?.files.find(f => f.difficulty === source.ref.difficulty)
  if (!topic || !file) return []
  const rows = await loadTopicFile(manifest, topic, source.ref.difficulty)
  const blocked = new Set(excludeIds)
  blocked.add(source.ref.id)
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 3
  if (safeLimit === 0) return []
  const seen = new Set<string>()
  const eligible = rows.filter(r => {
    if (blocked.has(r.id) || seen.has(r.id)) return false
    seen.add(r.id)
    return true
  })
  const picked = shuffleCopy(eligible).slice(0, Math.min(safeLimit, eligible.length))
  return picked.map(row => ({
    ref: {
      id: row.id,
      topicKey: topic.key,
      difficulty: source.ref.difficulty,
      sha256: file.sha256,
    },
    row: {
      ...row,
      options: [row.options[0], row.options[1], row.options[2], row.options[3]],
    },
  }))
}
