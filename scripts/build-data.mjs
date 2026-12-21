// Node 24. Run from the project root. The source is read-only.
import { createHash } from 'node:crypto'
import {
  lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const sections = [['Quantitative Aptitude', 16, 'q-'], ['Reasoning Aptitude', 12, 'r-']]
const levels = ['easy', 'medium', 'hard']
const seriesFolder = 'Number Series - Alphabet Cyclic Series'
const seriesLabel = 'Number Series / Alphabet Cyclic Series'
const textFields = ['id', 'section', 'topic', 'difficulty', 'subtopic', 'question', 'answer', 'explanation']
const fields = [...textFields, 'options', 'answerIndex'].sort()
const digest = value => createHash('sha256').update(value).digest('hex')
const nonempty = s => typeof s === 'string' && s.trim() !== '' && s.isWellFormed() && !s.includes('\0')
const check = (ok, message) => { if (!ok) throw new Error(message) }
const stat = path => lstatSync(path, { throwIfNoEntry: false })

function entries(dir, directories, expected) {
  const names = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const { name } = entry
    if (entry.isFile() && ['.DS_Store', 'Thumbs.db'].includes(name)) continue
    check((directories ? entry.isDirectory() : entry.isFile()) && nonempty(name)
      && !/[\\/\x00-\x1f\x7f]/u.test(name), `${dir}: unexpected entry ${JSON.stringify(name)}`)
    names.push(name)
  }
  names.sort() // locale-independent UTF-16 ordering
  if (expected) check(JSON.stringify(names) === JSON.stringify([...expected].sort()),
    `${dir}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(names)}`)
  return names
}

function parse(bytes, path) {
  // Strip a leading UTF-8 BOM only for parsing. Hash and publish the original bytes.
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) }
  catch (e) { throw new Error(`${path}: invalid UTF-8 or JSON: ${e.message}`) }
}

function scan(root, flexible = false) {
  const topics = [], payloads = [], keys = new Set(), seen = new Map()
  let bytes = 0
  entries(root, true, sections.map(([s]) => s))
  for (const [section, count, prefix] of sections) {
    const base = join(root, section)
    const folders = entries(base, true)
    if (!flexible) {
      check(folders.length === count, `${base}: expected ${count} folders, found ${folders.length}`)
    } else {
      check(folders.length >= 1, `${base}: expected at least 1 topic folder`)
    }
    if (prefix === 'r-' && !flexible) check(folders.includes(seriesFolder), `${base}: missing ${seriesFolder}`)
    for (const folder of folders) {
      const dir = join(base, folder)
      const key = prefix + digest(JSON.stringify([section, folder])).slice(0, 16)
      check(!keys.has(key), `${dir}: duplicate topic key ${key}`)
      keys.add(key)
      const expectedFiles = flexible ? null : levels.map(d => d + '.json')
      const presentFiles = entries(dir, false, expectedFiles)
      const activeLevels = flexible
        ? levels.filter(d => presentFiles.includes(d + '.json'))
        : levels
      if (flexible) {
        check(activeLevels.length >= 1, `${dir}: expected at least one difficulty JSON file`)
        check(
          presentFiles.every(f => levels.map(d => d + '.json').includes(f)),
          `${dir}: unexpected file(s) ${JSON.stringify(presentFiles)}`,
        )
      }
      const alias = prefix === 'r-' && folder === seriesFolder
      let topic = alias ? seriesLabel : undefined
      const files = []
      for (const difficulty of activeLevels) {
        const name = difficulty + '.json'
        const path = join(dir, name)
        const raw = readFileSync(path)
        const rows = parse(raw, path)
        if (!flexible) {
          check(Array.isArray(rows) && rows.length === 100, `${path}: expected an array of 100 questions`)
        } else {
          check(Array.isArray(rows) && rows.length >= 1, `${path}: expected a non-empty array of questions`)
        }
        const counts = new Map()
        for (const [i, row] of rows.entries()) {
          const at = `${path}[${i}]`
          check(row && JSON.stringify(Object.keys(row).sort()) === JSON.stringify(fields),
            `${at}: expected keys ${fields.join(', ')}`)
          for (const k of textFields) check(nonempty(row[k]), `${at}: invalid text in ${k}`)
          topic ??= row.topic
          check(row.section === section, `${at}: expected section ${section}`)
          check(row.topic === topic, `${at}: expected topic ${topic}, found ${row.topic}`)
          check(row.difficulty === difficulty, `${at}: expected difficulty ${difficulty}`)
          check(Array.isArray(row.options) && row.options.length === 4 && row.options.every(nonempty),
            `${at}: expected four nonempty options`)
          const j = row.answerIndex
          check(Number.isInteger(j) && j >= 0 && j <= 3, `${at}: expected answerIndex in 0..3`)
          check(row.options[j] === row.answer, `${at}: answer differs from options[answerIndex]`)
          check(!seen.has(row.id), `${at}: duplicate id ${row.id}, first at ${seen.get(row.id)}`)
          seen.set(row.id, at)
          counts.set(row.subtopic, (counts.get(row.subtopic) ?? 0) + 1)
        }
        const subtopics = [...counts.keys()].sort().map(k => [k, counts.get(k)])
        files.push({ difficulty, sha256: digest(raw), bytes: raw.length, count: rows.length, subtopics })
        bytes += raw.length
        payloads.push({ section, folder, name, raw })
      }
      if (!alias && topic !== folder) console.warn(`Check folder/label pair: ${dir} → ${topic}`)
      topics.push({ key, section, folder, topic, files })
    }
  }
  if (!flexible) {
    check(seen.size === 8400 && payloads.length === 84, 'Expected 84 files and 8400 unique questions')
  } else {
    check(seen.size >= 1 && payloads.length >= 1, 'Expected at least 1 file and 1 question')
  }
  const total = seen.size
  const version = digest(JSON.stringify({ schema: 1, bytes, total, topics }))
  return { manifest: { schema: 1, version, bytes, total, topics }, payloads }
}

// Resolve existing ancestors before testing overlap, including symlinked parents.
function canonical(path) {
  return stat(path) ? realpathSync(path) : join(canonical(dirname(path)), basename(path))
}
function contains(a, b) {
  const rel = relative(a, b)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

function build(source = 'APTI WEBSITE', output = 'public/data', flexible = false) {
  const src = realpathSync(resolve(source)), dst = canonical(resolve(output))
  check(!contains(src, dst) && !contains(dst, src), 'Source and output must be disjoint')
  const { manifest, payloads } = scan(src, flexible)
  const index = join(dst, 'manifest.json'), target = join(dst, manifest.version)
  if (stat(index)) {
    check(stat(index).isFile(), `${index}: expected regular file`)
    const old = parse(readFileSync(index), index)
    check(old?.schema === 1 && /^[0-9a-f]{64}$/.test(old.version) && Array.isArray(old.topics),
      `${index}: refusing to replace an unrelated manifest`)
  }
  mkdirSync(dst, { recursive: true })
  const stage = mkdtempSync(join(dst, '.build-'))
  try {
    if (stat(target)) {
      check(stat(target).isDirectory() && scan(target, flexible).manifest.version === manifest.version,
        `${target}: existing release is corrupt, refusing to overwrite`)
    } else {
      for (const { section, folder, name, raw } of payloads) {
        const dir = join(stage, 'release', section, folder)
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, name), raw, { flag: 'wx' })
      }
      renameSync(join(stage, 'release'), target)
    }
    writeFileSync(join(stage, 'manifest.json'), JSON.stringify(manifest) + '\n')
    renameSync(join(stage, 'manifest.json'), index) // Publish the pointer last.
  } finally {
    rmSync(stage, { recursive: true, force: true }) // Only this process's private stage.
  }
  console.log(`${manifest.total} questions, ${payloads.length} files, ${manifest.bytes} bytes, ${manifest.version}`)
}

try {
  const rawArgs = process.argv.slice(2)
  const flexible = rawArgs.includes('--flexible')
  const positional = rawArgs.filter(a => a !== '--flexible')
  check(positional.length <= 2, 'Usage: node scripts/build-data.mjs [--flexible] [sourceRoot] [outputRoot]')
  build(positional[0], positional[1], flexible)
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
