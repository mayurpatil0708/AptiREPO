import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const project = join(import.meta.dirname, '..')
const script = join(project, 'scripts', 'build-data.mjs')
const quant = 'Quantitative Aptitude', reasoning = 'Reasoning Aptitude'
const special = 'A, B & C - 10%'
const series = 'Number Series - Alphabet Cyclic Series'
const label = 'Number Series / Alphabet Cyclic Series'
const difficulties = ['easy', 'medium', 'hard']
const hash = input => createHash('sha256').update(input).digest('hex')

function fixture(t) {
  const cwd = mkdtempSync(join(project, '.data-test-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const source = join(cwd, 'APTI WEBSITE'), out = join(cwd, 'public', 'data')
  for (const [section, n, first] of [[quant, 16, special], [reasoning, 12, series]]) {
    for (let j = 0; j < n; j++) {
      const folder = j === 0 ? first : 'Topic ' + j
      const dir = join(source, section, folder)
      mkdirSync(dir, { recursive: true })
      for (const difficulty of difficulties) {
        const rows = Array.from({ length: 100 }, (_, i) => ({
          id: [section[0], j, difficulty, i].join('-'), section,
          topic: folder === series ? label : folder, difficulty,
          subtopic: i < 63 ? '__proto__' : 'Ratings',
          question: '₹ × √ ≥\n[ 5 | 8 | ? ]', options: ['a', 'b', 'c', 'd'],
          answer: 'a', answerIndex: 0, explanation: 'Synthetic data only.',
        }))
        const bom = difficulty === 'easy' ? '\uFEFF' : ''
        writeFileSync(join(dir, difficulty + '.json'), bom + JSON.stringify(rows))
      }
    }
  }
  function run(error, ...args) {
    const r = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' })
    assert.equal(r.status, error ? 1 : 0, r.stderr || r.stdout)
    if (error) assert.match(r.stderr, error)
  }
  return { cwd, source, out, run, index: join(out, 'manifest.json') }
}

test('default CLI preserves bytes, generates a deterministic catalog and retains old releases', t => {
  const { source, out, run, index } = fixture(t)
  run()
  const original = readFileSync(index)
  const { schema, version, bytes, total, topics, ...extra } = JSON.parse(original)
  assert.deepEqual([schema, total, topics.length, extra], [1, 8400, 28, {}])
  assert.equal(version, hash(JSON.stringify({ schema: 1, bytes, total, topics })))
  assert.equal(topics.find(t => t.folder === series).topic, label)
  assert.equal(new Set(topics.map(t => t.key)).size, 28)
  let size = 0
  for (const [i, topic] of topics.entries()) {
    const { key, section, folder, files } = topic
    assert.equal(section, i < 16 ? quant : reasoning)
    assert.equal(key, (i < 16 ? 'q-' : 'r-') + hash(JSON.stringify([section, folder])).slice(0, 16))
    assert.deepEqual(files.map(f => f.difficulty), difficulties)
    for (const { difficulty, ...meta } of files) {
      const path = join(section, folder, difficulty + '.json')
      const input = readFileSync(join(source, path))
      assert.deepEqual(readFileSync(join(out, version, path)), input)
      size += input.length
      assert.deepEqual(meta, { sha256: hash(input), bytes: input.length, count: 100,
        subtopics: [['Ratings', 37], ['__proto__', 63]] })
    }
  }
  assert.equal(bytes, size)
  run(null, source, out)
  assert.deepEqual(readFileSync(index), original)
  const path = join(quant, special, 'easy.json')
  const old = readFileSync(join(source, path))
  writeFileSync(join(source, path), Buffer.concat([old, Buffer.from('\n')]))
  run()
  const next = JSON.parse(readFileSync(index))
  assert.notEqual(next.version, version)
  assert.equal(next.topics[0].key, topics[0].key)
  assert.deepEqual(readFileSync(join(out, version, path)), old)
})

test('bad data fails before changing a published manifest', t => {
  const { run, source, index } = fixture(t)
  run()
  const original = readFileSync(index)
  const path = join(source, quant, special, 'medium.json')
  const valid = readFileSync(path)
  for (const [patch, diagnostic] of [
    [{ id: 'Q-0-easy-0' }, /duplicate id/], [{ answerIndex: 4 }, /answerIndex/],
    [{ answer: 'b' }, /answer differs/], [{ options: ['a'] }, /four nonempty/],
    [{ section: reasoning }, /expected section/], [{ topic: 'other' }, /expected topic/],
    [{ difficulty: 'hard' }, /expected difficulty/], [{ subtopic: ' ' }, /subtopic/],
    [{ extra: true }, /expected keys/], [{ question: undefined }, /expected keys/],
  ]) {
    const rows = JSON.parse(valid)
    Object.assign(rows[31], patch)
    writeFileSync(path, JSON.stringify(rows))
    run(diagnostic)
  }
  writeFileSync(path, '[]')
  run(/array of 100/)
  writeFileSync(path, Buffer.from([0xff]))
  run(/invalid UTF-8 or JSON/)
  writeFileSync(path, valid)
  const alias = join(source, reasoning, series, 'hard.json')
  const rows = JSON.parse(readFileSync(alias))
  rows[0].topic = series
  writeFileSync(alias, JSON.stringify(rows))
  run(/expected topic Number Series \//)
  assert.deepEqual(readFileSync(index), original)
})

test('rejects missing material, overlapping paths and unrelated manifests', t => {
  const { run, cwd, source, out, index } = fixture(t)
  run(/disjoint/, source, join(source, 'data'))
  run(/disjoint/, source, cwd)
  mkdirSync(out, { recursive: true })
  writeFileSync(index, '{}')
  run(/unrelated manifest/)
  assert.equal(readFileSync(index, 'utf8'), '{}')
  const dir = join(source, quant, special)
  renameSync(join(dir, 'hard.json'), join(dir, 'extra.json'))
  run(/expected .*hard.json/)
  renameSync(dir, join(cwd, 'missing'))
  run(/expected 16 folders/)
  assert.equal(existsSync(join(source, 'data')), false)
})

test('the browser loader accepts all 84 generated files and preserves a 63-label filter', async t => {
  const { source, out, run } = fixture(t)
  const { createLoader } = await import('../src/data/loader.ts')
  const path = join(source, quant, special, 'easy.json')
  const rows = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  rows.forEach((r,i) => { r.subtopic = 'Subtopic ' + (i % 63) })
  writeFileSync(path, JSON.stringify(rows))
  run()
  const base = 'https://example.org/repo/'
  const published = new Map([['manifest.json', readFileSync(join(out, 'manifest.json'))]])
  const index = JSON.parse(published.get('manifest.json'))
  for (const {section,folder,files} of index.topics) for (const f of files) {
    const parts = [index.version, section, folder, f.difficulty + '.json']
    published.set(parts.map(encodeURIComponent).join('/'), readFileSync(join(out,...parts)))
  }
  const calls = []
  t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(url.startsWith(base+'data/'))
    const key = url.slice((base+'data/').length)
    calls.push(key)
    assert.ok(published.has(key), 'Unexpected request ' + key)
    return new Response(published.get(key))
  })
  const loader = createLoader(base)
  const manifest = await loader.manifest()
  assert.deepEqual(calls, ['manifest.json'])
  const labels = manifest.topics[0].files[0].subtopics
  assert.equal(labels.length, 63)
  assert.equal(labels.reduce((n,[,count]) => n+count,0), 100)
  const ids = new Set()
  for (const topic of manifest.topics) for (const f of topic.files) {
    const rows = await loader.file(manifest,topic,f.difficulty)
    assert.equal(rows.length,100)
    for (const row of rows) ids.add(row.id)
  }
  assert.equal(ids.size,8400)
  assert.equal(calls.length,85)
})
