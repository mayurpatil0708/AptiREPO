import type { Difficulty, Manifest, Question, TopicEntry } from '../domain/models.ts'
import { createLoader, notifyAuthExpired, validateAndFreezeQuestions } from './loader.ts'
import { db, getActiveUserId } from '../store/db.ts'

export function getAppBaseURL(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
  return new URL(base, document.baseURI).href
}

let loaderSingleton: ReturnType<typeof createLoader> | null = null

export function getLoader() {
  if (!loaderSingleton) {
    loaderSingleton = createLoader(getAppBaseURL(), { maxCacheSize: 24 })
  }
  return loaderSingleton
}

export interface CatalogResult {
  manifest: Manifest
  stale: boolean
  error?: string
}

export async function loadCatalogWithFallback(): Promise<CatalogResult> {
  const loader = getLoader()
  let manifest: Manifest
  try {
    manifest = await loader.manifest()
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach catalog.'
    const saved = await db.catalogs.toArray()
    if (saved.length > 0) {
      const control = await db.meta.get('control')
      const preferredVersion =
        control && control.key === 'control' && 'catalogVersion' in control
          ? control.catalogVersion
          : null
      const storedAt =
        control && 'catalogVersion' in control
          ? control.catalogStoredAt
          : undefined
      const preferred = preferredVersion ? saved.find(c => c.version === preferredVersion) : undefined
      const fallback = preferred ?? [...saved].sort(
        (a, b) => (storedAt?.[b.version] ?? 0) - (storedAt?.[a.version] ?? 0),
      )[0]!
      return {
        manifest: fallback,
        stale: true,
        error: message,
      }
    }
    throw err
  }

  // Persist outside the offline-fallback catch so IndexedDB/quota errors propagate honestly.
  await db.transaction('rw', [db.catalogs, db.meta, db.sessions], async () => {
    await db.catalogs.put(manifest)
    const now = Date.now()
    const control = await db.meta.get('control')
    const existingStoredAt =
      control && 'catalogVersion' in control && control.catalogStoredAt
        ? control.catalogStoredAt
        : {}
    const nextStoredAt: Record<string, number> = { ...existingStoredAt, [manifest.version]: now }

    // Preserve any catalog referenced by open sessions plus the 2 most recently stored catalogs.
    const allCats = await db.catalogs.toArray()
    const openSessions = await db.sessions.where('status').anyOf('active', 'paused').toArray()
    const keep = new Set<string>([manifest.version])
    for (const s of openSessions) keep.add(s.version)
    const sortedCats = [...allCats].sort((a, b) => {
      if (a.version === manifest.version) return -1
      if (b.version === manifest.version) return 1
      return (nextStoredAt[b.version] ?? 0) - (nextStoredAt[a.version] ?? 0)
    })
    for (const c of sortedCats.slice(0, 2)) keep.add(c.version)
    for (const c of allCats) {
      if (!keep.has(c.version)) {
        await db.catalogs.delete(c.version)
        delete nextStoredAt[c.version]
      }
    }
    for (const version of Object.keys(nextStoredAt)) {
      if (!keep.has(version)) delete nextStoredAt[version]
    }

    if (!control) {
      await db.meta.put({
        key: 'control',
        openId: null,
        catalogVersion: manifest.version,
        generation: 1,
        queueBackfilled: true,
        catalogStoredAt: nextStoredAt,
      })
    } else if (control.key === 'control' && 'catalogVersion' in control) {
      await db.meta.put({
        ...control,
        catalogVersion: manifest.version,
        catalogStoredAt: nextStoredAt,
      })
    }
  })
  return { manifest, stale: false }
}

function isUrlEncodingCompatibilityError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : ''
  // Only retry unencoded comma/ampersand folder names on HTTP 404 from strict static servers.
  // Never retry offline/network errors, 401/403/5xx, or integrity mismatches.
  return /^HTTP 404\b/.test(msg)
}

function encodeSafeSubdelim(segment: string): string {
  if (
    typeof segment !== 'string' ||
    segment.trim().length === 0 ||
    segment === '.' ||
    segment === '..' ||
    /[\\/\x00-\x1f\x7f]/u.test(segment)
  ) {
    throw new Error('Unsafe data path segment')
  }
  return encodeURIComponent(segment).replace(/%2C/gi, ',').replace(/%26/gi, '&')
}

async function loadTopicFileFallback(
  manifest: Manifest,
  topic: TopicEntry,
  difficulty: Difficulty,
): Promise<readonly Question[]> {
  if (!/^[0-9a-f]{64}$/.test(manifest.version)) {
    throw new Error('Invalid manifest version')
  }
  if (topic.section !== 'Quantitative Aptitude' && topic.section !== 'Reasoning Aptitude') {
    throw new Error('Invalid section')
  }
  if (difficulty !== 'easy' && difficulty !== 'medium' && difficulty !== 'hard') {
    throw new Error('Invalid difficulty')
  }
  const f = topic.files.find(entry => entry.difficulty === difficulty)
  if (!f) throw new Error('Unknown difficulty for this release')
  const url = `${getAppBaseURL()}data/${encodeSafeSubdelim(manifest.version)}/${encodeSafeSubdelim(topic.section)}/${encodeSafeSubdelim(topic.folder)}/${difficulty}.json`
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(20_000)
      : undefined
  const resp = await fetch(url, signal ? { cache: 'force-cache', signal } : { cache: 'force-cache' })
  if (resp.status === 401) notifyAuthExpired()
  if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`)
  const bytes = await resp.arrayBuffer()
  if (bytes.byteLength !== f.bytes) {
    throw new Error(`Integrity check failed for ${url}`)
  }
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('Web Crypto unavailable')
  const digestBytes = new Uint8Array(await subtle.digest('SHA-256', bytes))
  const hex = Array.from(digestBytes, n => n.toString(16).padStart(2, '0')).join('')
  if (hex !== f.sha256) throw new Error(`Integrity check failed for ${url}`)
  const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  return validateAndFreezeQuestions(raw, f, topic)
}

export async function loadTopicFile(
  manifest: Manifest,
  topic: TopicEntry,
  difficulty: Difficulty,
): Promise<readonly Question[]> {
  const expectedUser = getActiveUserId()
  const targetDb = db
  let rows: readonly Question[]
  try {
    rows = await getLoader().file(manifest, topic, difficulty)
  } catch (err) {
    // Some static hosts/preview servers return 404 for %2C/%26 in folder names.
    if ((topic.folder.includes(',') || topic.folder.includes('&')) && isUrlEncodingCompatibilityError(err)) {
      rows = await loadTopicFileFallback(manifest, topic, difficulty)
    } else {
      throw err
    }
  }
  // Record opened file asynchronously without failing the read or writing after logout/DB close.
  if (targetDb === db && getActiveUserId() === expectedUser) {
    try {
      targetDb.openedFiles.put({
        version: manifest.version,
        topicKey: topic.key,
        difficulty,
        lastOpenedAt: Date.now(),
      }).catch(() => {})
    } catch {
      // Ignore synchronous DatabaseClosedError during scope switch/logout
    }
  }
  return rows
}

/** Fetch multiple (topic, difficulty) files with bounded concurrency (default 4). */
export async function loadFilesBounded(
  manifest: Manifest,
  requests: { topic: TopicEntry; difficulty: Difficulty }[],
  concurrency: number = 4,
): Promise<Map<string, readonly Question[]>> {
  const safeConcurrency =
    Number.isFinite(concurrency) && concurrency >= 1 ? Math.floor(concurrency) : 4
  const results = new Map<string, readonly Question[]>()
  const unique = new Map<string, { topic: TopicEntry; difficulty: Difficulty }>()
  for (const r of requests) {
    unique.set(`${r.topic.key}:${r.difficulty}`, r)
  }
  const queue = Array.from(unique.entries())
  const workers = Array.from({ length: Math.min(safeConcurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const entry = queue.shift()
      if (!entry) break
      const [key, req] = entry
      const rows = await loadTopicFile(manifest, req.topic, req.difficulty)
      results.set(key, rows)
    }
  })
  await Promise.all(workers)
  return results
}

export function getTopicByKey(manifest: Manifest, key: string): TopicEntry | undefined {
  return manifest.topics.find(t => t.key === key)
}

export function getTopicTotalCount(topic: TopicEntry): number {
  return topic.files.reduce((sum, f) => sum + f.count, 0)
}

export function getMergedSubtopics(
  topic: TopicEntry,
  levels: readonly Difficulty[],
): { label: string; count: number; byLevel: Record<Difficulty, number> }[] {
  const map = new Map<string, Record<Difficulty, number>>()
  for (const f of topic.files) {
    for (const [label, count] of f.subtopics) {
      let entry = map.get(label)
      if (!entry) {
        entry = { easy: 0, medium: 0, hard: 0 }
        map.set(label, entry)
      }
      entry[f.difficulty] += count
    }
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([label, byLevel]) => ({
      label,
      count: levels.reduce((s, lv) => s + byLevel[lv], 0),
      byLevel,
    }))
}
