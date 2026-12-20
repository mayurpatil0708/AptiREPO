import type { Difficulty, Manifest, Snapshot, WrongQueueItem } from '../../domain/models.ts'

export function buildDigestLookup(manifest: Manifest | null): Map<string, string> {
  const map = new Map<string, string>()
  if (!manifest) return map
  for (const t of manifest.topics) {
    for (const f of t.files) {
      map.set(`${t.key}:${f.difficulty}`, f.sha256)
    }
  }
  return map
}

export interface EnrichedQueueItem {
  item: WrongQueueItem
  snapshot: Snapshot | undefined
  isDue: boolean
  isHistorical: boolean
}

export function partitionQueue(
  queue: readonly WrongQueueItem[],
  snapshots: Map<string, Snapshot>,
  manifest: Manifest | null,
  now: number = Date.now(),
): {
  due: EnrichedQueueItem[]
  upcoming: EnrichedQueueItem[]
  historical: EnrichedQueueItem[]
} {
  const digests = buildDigestLookup(manifest)
  const due: EnrichedQueueItem[] = []
  const upcoming: EnrichedQueueItem[] = []
  const historical: EnrichedQueueItem[] = []

  const sorted = queue.slice().sort((a, b) => {
    if (a.dueAt !== b.dueAt) return a.dueAt - b.dueAt
    return a.ref.id < b.ref.id ? -1 : a.ref.id > b.ref.id ? 1 : 0
  })

  for (const item of sorted) {
    const snap = snapshots.get(`${item.ref.id}:${item.ref.sha256}`)
    const curSha = digests.get(`${item.ref.topicKey}:${item.ref.difficulty}`)
    const isHistorical = Boolean(curSha && curSha !== item.ref.sha256)
    // Keep queue items with a saved snapshot active in due/upcoming even if explanations updated the source file sha256
    const hasPlayableSnapshot = Boolean(snap)
    const isDue = (hasPlayableSnapshot || !isHistorical) && now >= item.dueAt
    const enriched: EnrichedQueueItem = { item, snapshot: snap, isDue, isHistorical }
    if (isHistorical && !hasPlayableSnapshot) historical.push(enriched)
    else if (isDue) due.push(enriched)
    else upcoming.push(enriched)
  }

  return { due, upcoming, historical }
}

export function getDigestMapByTopic(
  manifest: Manifest,
): Map<string, { version: string; digests: Record<Difficulty, string> }> {
  const map = new Map<string, { version: string; digests: Record<Difficulty, string> }>()
  for (const t of manifest.topics) {
    const easy = t.files.find(f => f.difficulty === 'easy')?.sha256 ?? ''
    const medium = t.files.find(f => f.difficulty === 'medium')?.sha256 ?? ''
    const hard = t.files.find(f => f.difficulty === 'hard')?.sha256 ?? ''
    map.set(t.key, {
      version: manifest.version,
      digests: { easy, medium, hard },
    })
  }
  return map
}
