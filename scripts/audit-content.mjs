// Read-only question bank content quality auditor.
// Never mutates any question, answer, option, or explanation.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const dataRoot = resolve(process.argv[2] ?? 'public/data')
const manifestPath = join(dataRoot, 'manifest.json')
if (!existsSync(manifestPath)) {
  console.error(`Manifest not found at ${manifestPath}`)
  process.exit(1)
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const seenText = new Map()
const duplicateQuestions = []
const duplicateOptions = []
const weakExplanations = []
const metadataIssues = []
const answerMismatches = []

const normalize = s =>
  String(s ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

let totalQuestions = 0
for (const topic of manifest.topics) {
  for (const file of topic.files) {
    const filePath = join(dataRoot, manifest.version, topic.section, topic.folder, `${file.difficulty}.json`)
    const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')
    const rows = JSON.parse(raw)

    for (const row of rows) {
      totalQuestions += 1
      const ref = `${topic.topic} / ${file.difficulty} / ${row.id}`

      // Metadata consistency
      if (row.section !== topic.section || row.topic !== topic.topic || row.difficulty !== file.difficulty) {
        metadataIssues.push({ ref, section: row.section, topic: row.topic, difficulty: row.difficulty })
      }

      // Answer integrity
      if (!Array.isArray(row.options) || row.options.length !== 4 || row.options[row.answerIndex] !== row.answer) {
        answerMismatches.push({ ref, answerIndex: row.answerIndex })
      }

      // Duplicate options within a question
      const optNorms = (row.options ?? []).map(o => String(o ?? '').trim().toLowerCase())
      if (new Set(optNorms).size < optNorms.length) {
        duplicateOptions.push({ ref, options: row.options })
      }

      // Missing or unusually short explanations
      const expl = String(row.explanation ?? '').trim()
      if (expl.length < 20) {
        weakExplanations.push({ ref, length: expl.length, preview: expl.slice(0, 60) })
      }

      // Duplicate normalized question text
      const normQ = normalize(row.question)
      if (normQ.length > 0) {
        const prev = seenText.get(normQ)
        if (prev) {
          duplicateQuestions.push({ ref, matches: prev, preview: String(row.question).slice(0, 80) })
        } else {
          seenText.set(normQ, ref)
        }
      }
    }
  }
}

const report = {
  manifestVersion: manifest.version,
  totalTopics: manifest.topics.length,
  totalQuestions,
  summary: {
    duplicateQuestionTexts: duplicateQuestions.length,
    duplicateOptionsWithinQuestion: duplicateOptions.length,
    shortOrMissingExplanations: weakExplanations.length,
    metadataIssues: metadataIssues.length,
    answerMismatches: answerMismatches.length,
  },
  samples: {
    duplicateQuestions: duplicateQuestions.slice(0, 15),
    duplicateOptions: duplicateOptions.slice(0, 15),
    weakExplanations: weakExplanations.slice(0, 15),
    metadataIssues: metadataIssues.slice(0, 15),
    answerMismatches: answerMismatches.slice(0, 15),
  },
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(`Content Audit (${manifest.version.slice(0, 12)}…)`)
  console.log(`  Total topics:                 ${report.totalTopics}`)
  console.log(`  Total questions:              ${report.totalQuestions}`)
  console.log(`  Answer mismatches:            ${report.summary.answerMismatches}`)
  console.log(`  Metadata mismatches:          ${report.summary.metadataIssues}`)
  console.log(`  Duplicate option sets:        ${report.summary.duplicateOptionsWithinQuestion}`)
  console.log(`  Short/missing explanations:   ${report.summary.shortOrMissingExplanations}`)
  console.log(`  Duplicate question texts:     ${report.summary.duplicateQuestionTexts}`)
  if (report.summary.duplicateOptionsWithinQuestion > 0) {
    console.log('\nSample duplicate options:')
    for (const item of report.samples.duplicateOptions.slice(0, 5)) {
      console.log(`  - ${item.ref}: ${JSON.stringify(item.options)}`)
    }
  }
  if (report.summary.duplicateQuestionTexts > 0) {
    console.log('\nSample duplicate question texts:')
    for (const item of report.samples.duplicateQuestions.slice(0, 5)) {
      console.log(`  - ${item.ref} duplicates ${item.matches}: ${JSON.stringify(item.preview)}`)
    }
  }
  if (report.summary.shortOrMissingExplanations > 0) {
    console.log('\nSample short explanations:')
    for (const item of report.samples.weakExplanations.slice(0, 5)) {
      console.log(`  - ${item.ref} (${item.length} chars): ${JSON.stringify(item.preview)}`)
    }
  }
}
if (report.summary.answerMismatches > 0 || report.summary.metadataIssues > 0) {
  process.exitCode = 1
}
