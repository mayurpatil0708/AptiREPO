import type { Difficulty, Manifest, Question, TopicEntry } from '../domain/models.ts'
import { createLoader } from './loader.ts'
import { db } from '../store/db.ts'

export function getAppBaseURL(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
  return new URL(base, document.baseURI).href
}

let loaderSingleton: ReturnType<typeof createLoader> | null = null

export function getLoader() {
  if (!loaderSingleton) {
    loaderSingleton = createLoader(getAppBaseURL())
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
  try {
    const manifest = await loader.manifest()
    // Save latest valid catalog in IndexedDB and update control pointer
    await db.transaction('rw', db.catalogs, db.meta, async () => {
      await db.catalogs.put(manifest)
      const control = await db.meta.get('control')
      if (!control) {
        await db.meta.put({
          key: 'control',
          openId: null,
          catalogVersion: manifest.version,
          generation: 1,
        })
      } else if (control.key === 'control' && 'catalogVersion' in control) {
        await db.meta.put({ ...control, catalogVersion: manifest.version })
      }
      // Retain only current catalog and any catalog referenced by an open session
      const allCats = await db.catalogs.toArray()
      for (const c of allCats) {
        if (c.version !== manifest.version) {
          // Keep max 2 versions for historical lookup safety
          if (allCats.length > 3) {
            await db.catalogs.delete(c.version)
          }
        }
      }
    })
    return { manifest, stale: false }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach catalog.'
    const saved = await db.catalogs.toArray()
    if (saved.length > 0) {
      const control = await db.meta.get('control')
      const preferred = control && control.key === 'control' && 'catalogVersion' in control
        ? saved.find(c => c.version === control.catalogVersion)
        : undefined
      return {
        manifest: preferred ?? saved[saved.length - 1]!,
        stale: true,
        error: message,
      }
    }
    throw err
  }
}

async function loadTopicFileFallback(
  manifest: Manifest,
  topic: TopicEntry,
  difficulty: Difficulty,
): Promise<readonly Question[]> {
  const f = topic.files.find(entry => entry.difficulty === difficulty)
  if (!f) throw new Error('Unknown difficulty for this release')
  const encodeSafeSubdelim = (s: string) =>
    encodeURIComponent(s).replace(/%2C/gi, ',').replace(/%26/gi, '&')
  const url = `${getAppBaseURL()}data/${encodeSafeSubdelim(manifest.version)}/${encodeSafeSubdelim(topic.section)}/${encodeSafeSubdelim(topic.folder)}/${difficulty}.json`
  const resp = await fetch(url, { cache: 'force-cache' })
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
  const rows = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as Question[]
  return Object.freeze(rows.map(r => Object.freeze({ ...r, options: Object.freeze(r.options) as unknown as [string, string, string, string] })))
}

export async function loadTopicFile(
  manifest: Manifest,
  topic: TopicEntry,
  difficulty: Difficulty,
): Promise<readonly Question[]> {
  let rows: readonly Question[]
  try {
    rows = await getLoader().file(manifest, topic, difficulty)
  } catch (err) {
    // Some static hosts/preview servers return SPA fallback for %2C/%26 in folder names.
    if (topic.folder.includes(',') || topic.folder.includes('&')) {
      rows = await loadTopicFileFallback(manifest, topic, difficulty)
    } else {
      throw err
    }
  }
  // Record opened file asynchronously without failing the read
  db.openedFiles.put({
    version: manifest.version,
    topicKey: topic.key,
    difficulty,
    lastOpenedAt: Date.now(),
  }).catch(() => {})
  return rows
}

/** Fetch multiple (topic, difficulty) files with bounded concurrency of 4. */
export async function loadFilesBounded(
  manifest: Manifest,
  requests: { topic: TopicEntry; difficulty: Difficulty }[],
  concurrency: number = 4,
): Promise<Map<string, readonly Question[]>> {
  const results = new Map<string, readonly Question[]>()
  const unique = new Map<string, { topic: TopicEntry; difficulty: Difficulty }>()
  for (const r of requests) {
    unique.set(`${r.topic.key}:${r.difficulty}`, r)
  }
  const queue = Array.from(unique.entries())
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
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
