import { describe, expect, it } from 'vitest'
import { parseBlocks, splitExplanationSteps } from '../src/utils/blocks.ts'

describe('parseBlocks', () => {
  it('parses markdown pipe tables with alignments', () => {
    const src = [
      'Sales in ₹:',
      '',
      '| Center | 2021 | 2022 |',
      '| :--- | ---: | :---: |',
      '| Pune | 164 | 235 |',
      '| Noida | 209 | 305 |',
      '',
      'Which center grew most?',
    ].join('\n')

    const blocks = parseBlocks(src)
    expect(blocks.map(b => b.type)).toEqual(['paragraph', 'table', 'paragraph'])
    const tbl = blocks[1]!
    if (tbl.type === 'table') {
      expect(tbl.headers).toEqual(['Center', '2021', '2022'])
      expect(tbl.alignments).toEqual(['left', 'right', 'center'])
      expect(tbl.rows).toHaveLength(2)
    }
  })

  it('parses bracket matrices and falls back on ragged rows', () => {
    const good = 'Find ?:\n[  5 |  8 |  ? ]\n[  6 |  3 | 12 ]\n[  9 | 10 |  2 ]'
    const blocks = parseBlocks(good)
    expect(blocks[1]?.type).toBe('matrix')
    if (blocks[1]?.type === 'matrix') {
      expect(blocks[1].rows).toHaveLength(3)
      expect(blocks[1].rows[0]).toEqual(['5', '8', '?'])
    }

    const ragged = '[ 1 | 2 | 3 ]\n[ 4 | 5 ]'
    const rBlocks = parseBlocks(ragged)
    expect(rBlocks[0]?.type).toBe('pre')
  })

  it('parses statement/conclusion headings safely', () => {
    const src = 'Statements:\n1. All macros are scripts.\nConclusions:\nI. Some scripts are modules.'
    const blocks = parseBlocks(src)
    expect(blocks.map(b => b.type)).toEqual(['heading-section', 'heading-section'])
  })

  it('splits numbered explanation steps cleanly', () => {
    const { steps, hasSteps } = splitExplanationSteps('Step 1: Find ratio.\nStep 2: Multiply by 100.')
    expect(hasSteps).toBe(true)
    expect(steps).toHaveLength(2)
  })
})
