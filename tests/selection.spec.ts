import { describe, expect, it } from 'vitest'
import { orderPoolsForAllocation, resolvePools, type PoolCandidate } from '../src/data/selection.ts'
import type { FileEntry, TopicEntry } from '../src/domain/models.ts'
import { csvSafeCell, parsePenaltyToHundredths } from '../src/utils/format.ts'

function mkCand(key: string, diff: 'easy' | 'medium' | 'hard', cap: number): PoolCandidate {
  const file: FileEntry = { difficulty: diff, sha256: 'a'.repeat(64), bytes: 100, count: cap, subtopics: [['General', cap]] }
  const topic: TopicEntry = { key, section: 'Quantitative Aptitude', folder: key, topic: key, files: [file] }
  return { topicKey: key, section: 'Quantitative Aptitude', topic, file, difficulty: diff, subtopics: [], capacity: cap }
}

describe('selection & formatting helpers', () => {
  it('redistributes quotas fairly across pools [1,2,7] -> [1,2,4]', () => {
    const pools = resolvePools([mkCand('q-1', 'easy', 1), mkCand('q-2', 'easy', 2), mkCand('q-3', 'easy', 7)], 7)
    expect(pools.map(p => p.count)).toEqual([1, 2, 4])
  })

  it('rotates difficulties across topics in allocation order', () => {
    const cands = [
      mkCand('q-a', 'easy', 10), mkCand('q-a', 'medium', 10), mkCand('q-a', 'hard', 10),
      mkCand('q-b', 'easy', 10), mkCand('q-b', 'medium', 10), mkCand('q-b', 'hard', 10),
      mkCand('q-c', 'easy', 10), mkCand('q-c', 'medium', 10), mkCand('q-c', 'hard', 10),
    ]
    const ordered = orderPoolsForAllocation(cands, 0)
    expect(ordered.slice(0, 3).map(x => `${x.topicKey}-${x.difficulty}`)).toEqual([
      'q-a-easy',
      'q-b-medium',
      'q-c-hard',
    ])
  })

  it('parses decimal penalties as exact hundredths', () => {
    expect(parsePenaltyToHundredths('0.25')).toBe(25)
    expect(parsePenaltyToHundredths('0')).toBe(0)
    expect(parsePenaltyToHundredths('1.00')).toBe(100)
    expect(parsePenaltyToHundredths('1.25')).toBeNull()
    expect(parsePenaltyToHundredths('-0.25')).toBeNull()
  })

  it('neutralizes CSV formula injection cells', () => {
    expect(csvSafeCell('=SUM(A1:A2)')).toBe(`"'=SUM(A1:A2)"`)
    expect(csvSafeCell(' +cmd')).toBe(`"' +cmd"`)
    expect(csvSafeCell('hello "world"')).toBe(`"hello ""world"""`)
  })
})
