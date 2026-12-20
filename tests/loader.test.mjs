import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createLoader, dataURL } from '../src/data/loader.ts'

const base = 'https://example.org/placement-app/'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

// Synthetic in-memory release, including a UTF-8 BOM on each file.
function fixture() {
  const data = new Map()
  const topics = Array.from({ length: 28 }, (_, i) => {
    const section = i < 16 ? 'Quantitative Aptitude' : 'Reasoning Aptitude'
    const key = (i < 16 ? 'q-' : 'r-') + i.toString(16).padStart(16, '0')
    const folder = i === 16 ? 'Number Series - Alphabet Cyclic Series' : 'Topic ' + i
    const topic = folder.replace(' - ', ' / ')
    const files = ['easy', 'medium', 'hard'].map(difficulty => {
      const rows = Array.from({ length: 100 }, (_, j) => ({
        id: `${i}-${difficulty}-${j}`, section, topic, difficulty, subtopic: 'Sample',
        question: '√4 = ?', options: ['2', '4', '1', '0'], answerIndex: 0, answer: '2', explanation: '2² = 4'
      }))
      const raw = Buffer.from('\uFEFF' + JSON.stringify(rows))
      data.set([section, folder, difficulty + '.json'].map(encodeURIComponent).join('/'), raw)
      return { difficulty, sha256: sha(raw), bytes: raw.length, count: 100, subtopics: [['Sample', 100]] }
    })
    return { section, topic, folder, key, files }
  })
  const bytes = [...data.values()].reduce((sum, file) => sum + file.length, 0)
  const manifest = { schema: 1, bytes, total: 8400, topics }
  manifest.version = sha(JSON.stringify(manifest))
  const get = url => data.get(url.slice((base + 'data/' + manifest.version + '/').length))
  return { manifest, get }
}
const { manifest: m, get } = fixture()

test('keeps the Vite base and encodes each raw segment exactly once', () => {
  assert.equal(dataURL(base, 'A & B, 50% - #1?', 'easy.json'),
    base + 'data/A%20%26%20B%2C%2050%25%20-%20%231%3F/easy.json')
  assert.equal(dataURL(base, '%2F'), base + 'data/%252F')
  for (const value of ['.', '..', '', ' ', '/', 'a\\b', 'x\n', 'A / B', '\0']) {
    assert.throws(() => dataURL(base, value))
  }
  for (const root of ['file:///x/', '/repo/', 'https://example.org/repo', base + '?q=/']) {
    assert.throws(() => dataURL(root, 'manifest.json'))
  }
})

test('coalesces concurrent manifest requests, rejects malformed metadata and revalidates', async t => {
  let n = 0
  const invalid = structuredClone(m)
  invalid.topics[0].files[0].subtopics[0][1] = 99
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, base + 'data/manifest.json')
    assert.equal(init.cache, 'no-cache')
    return Response.json(++n === 1 ? invalid : m)
  })
  const loader = createLoader(base)
  await assert.rejects(loader.manifest(), /subtopic/)
  const [a, b] = await Promise.all([loader.manifest(), loader.manifest()])
  assert.equal(a, b)
  assert.deepEqual(a, m)
  await loader.manifest()
  assert.equal(n, 3)
})

test('loads one request per concurrent group, uses the folder alias, and retries same-size bad bytes', async t => {
  const policies = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, base + 'data/' + m.version +
      '/Reasoning%20Aptitude/Number%20Series%20-%20Alphabet%20Cyclic%20Series/easy.json')
    policies.push(init.cache)
    const raw = Buffer.from(get(url))
    if (policies.length === 1) raw[0] ^= 1
    return new Response(raw)
  })
  const loader = createLoader(base)
  const load = () => loader.file(m, m.topics[16], 'easy')
  const [a, b] = await Promise.all([load(), load()])
  assert.equal(a, b)
  assert.equal(await load(), a)
  assert.equal(a[0].topic, 'Number Series / Alphabet Cyclic Series')
  assert.equal(a[0].question, '√4 = ?')
  assert.throws(() => { a[0].options[0] = 'corrupt' })
  assert.deepEqual(policies, ['force-cache', 'reload'])
})

test('drops rejected requests after HTTP and integrity failures', async t => {
  let attempts = 0
  t.mock.method(globalThis, 'fetch', async url => {
    if (++attempts === 1) return new Response('', { status: 503 })
    return new Response(attempts <= 3 ? 'truncated' : get(url))
  })
  const loader = createLoader(base)
  const load = () => loader.file(m, m.topics[0], 'medium')
  await assert.rejects(load(), /503/)
  await assert.rejects(load(), /Integrity/)
  assert.equal((await load()).length, 100)
  assert.equal(attempts, 4)
})

test('retains six files, evicts least recently used, and separates versions', async t => {
  let count = 0
  t.mock.method(globalThis, 'fetch', async url => { count++; return new Response(get(url)) })
  const loader = createLoader(base)
  const load = i => loader.file(m, m.topics[i], 'hard')
  for (const i of [0, 1, 2, 3, 4, 5, 0, 6, 0]) await load(i)
  assert.equal(count, 7)
  await load(1)
  assert.equal(count, 8)
  await loader.file({ ...m, version: sha('new') }, m.topics[0], 'hard')
  assert.equal(count, 9)
})
