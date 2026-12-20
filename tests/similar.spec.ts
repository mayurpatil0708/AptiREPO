import { describe, expect, it, vi } from 'vitest'
import type { Manifest, QuestionRow, Snapshot } from '../src/domain/models.ts'
import * as catalog from '../src/data/catalog.ts'
import { findBroaderTopicQuestions, findSimilarQuestions } from '../src/data/similar.ts'

const sha = 'c'.repeat(64)

function mkRow(id: string, subtopic: string): QuestionRow {
  const options: [string, string, string, string] = ['1', '2', '3', '4']
  return {
    id,
    section: 'Quantitative Aptitude',
    topic: 'Percentage',
    difficulty: 'easy',
    subtopic,
    question: `Q ${id} (${subtopic})`,
    options,
    answer: '1',
    answerIndex: 0,
    explanation: 'Steps',
  }
}

const manifest: Manifest = {
  version: sha,
  total: 6,
  topics: [
    {
      key: 'q-pct',
      section: 'Quantitative Aptitude',
      topic: 'Percentage',
      folder: 'Percentage',
      files: [
        {
          difficulty: 'easy',
          path: 'easy.json',
          sha256: sha,
          count: 6,
          subtopics: [
            ['Successive Change', 4],
            ['Simple Ratio', 2],
          ],
        },
      ],
    },
  ],
}

const rows: QuestionRow[] = [
  mkRow('src', 'Successive Change'),
  mkRow('m1', 'Successive Change'),
  mkRow('m2', 'Successive Change'),
  mkRow('m3', 'Successive Change'),
  mkRow('m3', 'Successive Change'), // duplicate row should be deduplicated
  mkRow('other1', 'Simple Ratio'),
  mkRow('other2', 'Simple Ratio'),
]

const sourceSnap: Snapshot = {
  ref: { id: 'src', topicKey: 'q-pct', difficulty: 'easy', sha256: sha },
  row: rows[0]!,
}

describe('findSimilarQuestions & explicit broader fallback', () => {
  it('returns exact same subtopic and difficulty, excludes original and duplicates', async () => {
    vi.spyOn(catalog, 'loadTopicFile').mockResolvedValue(rows)
    const res = await findSimilarQuestions(manifest, sourceSnap, new Set(['m1']), 3)
    expect(res.scope).toBe('exact-subtopic')
    expect(res.availableExact).toBe(2) // m2 and m3 (m1 excluded, src excluded, dup m3 deduped)
    expect(res.snapshots.map(s => s.ref.id).sort()).toEqual(['m2', 'm3'])
    expect(res.snapshots.every(s => s.row.subtopic === 'Successive Change')).toBe(true)
  })

  it('never silently widens scope when exact subtopic has zero matches', async () => {
    vi.spyOn(catalog, 'loadTopicFile').mockResolvedValue(rows)
    const res = await findSimilarQuestions(manifest, sourceSnap, new Set(['m1', 'm2', 'm3']), 3)
    expect(res.scope).toBe('none')
    expect(res.availableExact).toBe(0)
    expect(res.availableBroaderTopic).toBe(2) // other1, other2
    expect(res.snapshots).toHaveLength(0)

    const broader = await findBroaderTopicQuestions(manifest, sourceSnap, new Set(['m1', 'm2', 'm3']), 3)
    expect(broader.map(s => s.ref.id).sort()).toEqual(['other1', 'other2'])
  })
})
