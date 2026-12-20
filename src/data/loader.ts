import type { Difficulty, FileEntry, Manifest, Question, TopicEntry } from '../domain/models.ts'

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

const label = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0
const digest = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const positive = (n: number) => Number.isSafeInteger(n) && n > 0

function encodeSegment(s: string): string {
  check(label(s) && s !== '.' && s !== '..' && !/[\\/\x00-\x1f\x7f]/u.test(s), 'Unsafe data path segment')
  return encodeURIComponent(s)
}

// base = new URL(import.meta.env.BASE_URL, document.baseURI).href
export function dataURL(base: string, ...segments: string[]): string {
  const root = new URL(base)
  check(['https:', 'http:'].includes(root.protocol) && !root.username && !root.password &&
    base.endsWith('/') && !/[?#]/.test(base), 'Expected an absolute HTTP(S) directory URL')
  return new URL('data/' + segments.map(encodeSegment).join('/'), root).href
}

function parseManifest(raw: unknown): Manifest {
  const m = raw as Manifest
  check(m?.schema === 1 && digest(m.version) && positive(m.bytes) && m.total === 8400 &&
    Array.isArray(m.topics) && m.topics.length === 28, 'Invalid manifest header')
  const keys = new Set<string>(), paths = new Set<string>()
  let bytes = 0, quant = 0
  for (const t of m.topics) {
    check(t?.section === 'Quantitative Aptitude' || t?.section === 'Reasoning Aptitude', 'Unknown section')
    const q = t.section === 'Quantitative Aptitude'
    if (q) quant++
    const path = t.section + '/' + encodeSegment(t.folder)
    check(label(t.key) && /^[qr]-[0-9a-f]{16}$/.test(t.key) && t.key[0] === (q ? 'q' : 'r') &&
      !keys.has(t.key) && !paths.has(path) && label(t.topic) && Array.isArray(t.files) &&
      t.files.length === 3, 'Invalid or duplicate topic')
    keys.add(t.key)
    paths.add(path)
    const levels = new Set(['easy', 'medium', 'hard'])
    for (const f of t.files) {
      check(levels.delete(f?.difficulty) && f.count === 100 && positive(f.bytes) &&
        digest(f.sha256) && Array.isArray(f.subtopics), 'Invalid file metadata')
      const names = new Set<string>()
      let count = 0
      for (const pair of f.subtopics) {
        check(Array.isArray(pair) && pair.length === 2 && label(pair[0]) && !names.has(pair[0]) &&
          positive(pair[1]), 'Invalid subtopic')
        names.add(pair[0])
        count += pair[1]
      }
      check(count === f.count, 'Incorrect subtopic totals')
      bytes += f.bytes
    }
  }
  check(quant === 16 && bytes === m.bytes, 'Incorrect manifest totals')
  return m
}

async function read(url: string, cache: RequestCache): Promise<ArrayBuffer> {
  const response = await fetch(url, { cache })
  check(response.ok, `HTTP ${response.status} for ${url}`)
  return response.arrayBuffer()
}

function parse(bytes: ArrayBuffer): unknown {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
}

// The generator validates each field. Verify the exact published bytes before decoding a possible BOM.
async function load(url: string, f: FileEntry, t: TopicEntry): Promise<readonly Question[]> {
  const subtle = globalThis.crypto?.subtle
  check(subtle, 'Question verification requires Web Crypto on HTTPS or localhost')
  for (const policy of ['force-cache', 'reload'] as const) {
    const bytes = await read(url, policy)
    if (bytes.byteLength !== f.bytes) continue
    const hash = new Uint8Array(await subtle.digest('SHA-256', bytes))
    if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== f.sha256) continue
    const rows = parse(bytes) as Question[]
    check(Array.isArray(rows) && rows.length === f.count, 'Incorrect question count')
    for (const row of rows) {
      check(row?.section === t.section && row.topic === t.topic && row.difficulty === f.difficulty &&
        [row.id, row.subtopic, row.question, row.explanation, row.answer].every(label) &&
        Array.isArray(row.options) && row.options.length === 4 && row.options.every(label) &&
        Number.isInteger(row.answerIndex) && row.options[row.answerIndex] === row.answer, 'Invalid question')
      Object.freeze(row.options)
      Object.freeze(row)
    }
    return Object.freeze(rows)
  }
  throw new Error(`Integrity check failed for ${url}`)
}

export function createLoader(base: string) {
  const index = dataURL(base, 'manifest.json')
  let pending: Promise<Manifest> | undefined
  const cache = new Map<string, readonly Question[]>()
  const inflight = new Map<string, Promise<readonly Question[]>>()

  function manifest(): Promise<Manifest> {
    return pending ??= read(index, 'no-cache').then(parse).then(parseManifest)
      .finally(() => { pending = undefined })
  }

  async function file(m: Manifest, topic: TopicEntry, difficulty: Difficulty): Promise<readonly Question[]> {
    const t = m.topics.find(entry => entry.key === topic.key)
    const f = t?.files.find(entry => entry.difficulty === difficulty)
    check(t && f, 'Unknown topic or difficulty for this release')
    const url = dataURL(base, m.version, t.section, t.folder, difficulty + '.json')
    const key = url + '#' + f.sha256
    const hit = cache.get(key)
    if (hit) {
      cache.delete(key)
      cache.set(key, hit)
      return hit
    }
    const existing = inflight.get(key)
    if (existing) return existing
    const request = load(url, f, t).then(rows => {
      cache.set(key, rows)
      if (cache.size > 6) cache.delete(cache.keys().next().value!)
      return rows
    }).finally(() => { inflight.delete(key) })
    inflight.set(key, request)
    return request
  }
  return { manifest, file }
}
