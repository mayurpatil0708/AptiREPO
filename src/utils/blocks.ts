export type Align = 'left' | 'center' | 'right'

export type ContentBlock =
  | { type: 'matrix'; rows: string[][]; raw: string }
  | { type: 'table'; headers: string[]; alignments: Align[]; rows: string[][]; raw: string }
  | { type: 'heading-section'; label: string; inline: string; lines: string[]; raw: string }
  | { type: 'pre'; text: string; raw: string }
  | { type: 'paragraph'; text: string; raw: string }

function splitUnescapedPipes(line: string): string[] {
  const trimmed = line.trim()
  let inner = trimmed
  if (inner.startsWith('|')) inner = inner.slice(1)
  if (inner.endsWith('|') && !inner.endsWith('\\|')) inner = inner.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!
    if (ch === '\\' && inner[i + 1] === '|') {
      cur += '|'
      i++
    } else if (ch === '|') {
      cells.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  cells.push(cur.trim())
  return cells
}

function isMatrixLine(line: string): string[] | null {
  const t = line.trim()
  if (!t.startsWith('[') || !t.endsWith(']')) return null
  const inside = t.slice(1, -1)
  if (!inside.includes('|')) return null
  const cells = splitUnescapedPipes(inside)
  if (cells.length < 2 || cells.some(c => c.length === 0)) return null
  return cells
}

function isSeparatorLine(line: string): Align[] | null {
  const t = line.trim()
  if (!t.includes('|') && !t.includes('-')) return null
  const cells = splitUnescapedPipes(t)
  if (cells.length < 2) return null
  const aligns: Align[] = []
  for (const c of cells) {
    if (!/^:?-{2,}:?$/.test(c)) return null
    if (c.startsWith(':') && c.endsWith(':')) aligns.push('center')
    else if (c.endsWith(':')) aligns.push('right')
    else aligns.push('left')
  }
  return aligns
}

const SECTION_HEAD_RE = /^(Statements?|Premises?|Conclusions?|Arguments?|Assumptions?|Clues?)(\s+(?:I{1,3}|IV|V|\d+))?\s*:(.*)$/i

function isAlignedLine(line: string): boolean {
  if (line.includes('\t')) return true
  if (/\S {3,}\S/.test(line)) return true
  return false
}

export function parseBlocks(source: string): ContentBlock[] {
  const normalized = source.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  const blocks: ContentBlock[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]!
    if (line.trim() === '') {
      i++
      continue
    }

    // 1. Matrix run first
    const firstMatrix = isMatrixLine(line)
    if (firstMatrix) {
      const start = i
      const rows: string[][] = [firstMatrix]
      i++
      while (i < lines.length) {
        const nextCells = isMatrixLine(lines[i]!)
        if (!nextCells) break
        rows.push(nextCells)
        i++
      }
      const raw = lines.slice(start, i).join('\n')
      const width = rows[0]!.length
      if (rows.every(r => r.length === width)) {
        blocks.push({ type: 'matrix', rows, raw })
      } else {
        blocks.push({ type: 'pre', text: raw, raw })
      }
      continue
    }

    // 2. Pipe table (header + separator of matching width)
    if (line.includes('|') && i + 1 < lines.length) {
      const aligns = isSeparatorLine(lines[i + 1]!)
      if (aligns) {
        const headers = splitUnescapedPipes(line)
        if (headers.length >= 2 && headers.length === aligns.length) {
          const start = i
          const rows: string[][] = []
          let ragged = false
          i += 2
          while (i < lines.length) {
            const rl = lines[i]!
            if (rl.trim() === '' || !rl.includes('|')) break
            const cells = splitUnescapedPipes(rl)
            if (cells.length !== headers.length) {
              ragged = true
              i++
              continue
            }
            rows.push(cells)
            i++
          }
          const raw = lines.slice(start, i).join('\n')
          if (!ragged && rows.length > 0) {
            blocks.push({ type: 'table', headers, alignments: aligns, rows, raw })
          } else {
            blocks.push({ type: 'pre', text: raw, raw })
          }
          continue
        }
      }
    }

    // 3. Heading sections (Statements:, Conclusions:, Argument I:, etc.)
    const headMatch = SECTION_HEAD_RE.exec(line.trim())
    if (headMatch) {
      const start = i
      const label = (headMatch[1]! + (headMatch[2] ?? '')).trim() + ':'
      const inline = (headMatch[3] ?? '').trim()
      const secLines: string[] = []
      i++
      while (i < lines.length) {
        const next = lines[i]!
        if (next.trim() === '') break
        if (SECTION_HEAD_RE.test(next.trim())) break
        if (isMatrixLine(next)) break
        if (next.includes('|') && i + 1 < lines.length && isSeparatorLine(lines[i + 1]!)) break
        // Stop on trailing question prompt after statement blocks
        if (/^(Which|What|How|Find|Choose|Select|In which|Identify)\b/i.test(next.trim()) && secLines.length > 0 && !/^\s*(?:I{1,3}|IV|V|\d+)[.)]/i.test(next.trim())) {
          break
        }
        secLines.push(next)
        i++
      }
      blocks.push({
        type: 'heading-section',
        label,
        inline,
        lines: secLines,
        raw: lines.slice(start, i).join('\n'),
      })
      continue
    }

    // 4. Aligned / tabular monospace lines
    if (isAlignedLine(line)) {
      const start = i
      i++
      while (i < lines.length && lines[i]!.trim() !== '' && isAlignedLine(lines[i]!)) {
        i++
      }
      const raw = lines.slice(start, i).join('\n')
      blocks.push({ type: 'pre', text: raw, raw })
      continue
    }

    // 5. Regular paragraph (stop before blank line, matrix, pipe table, heading section, or aligned block)
    const start = i
    i++
    while (i < lines.length) {
      const next = lines[i]!
      if (next.trim() === '') break
      if (isMatrixLine(next)) break
      if (next.includes('|') && i + 1 < lines.length && isSeparatorLine(lines[i + 1]!)) break
      if (SECTION_HEAD_RE.test(next.trim())) break
      if (isAlignedLine(next)) break
      i++
    }
    const raw = lines.slice(start, i).join('\n')
    blocks.push({ type: 'paragraph', text: raw, raw })
  }

  return blocks
}

export function splitExplanationSteps(explanation: string): { steps: string[]; hasSteps: boolean } {
  const normalized = explanation.replace(/\r\n?/g, '\n').trim()
  const lines = normalized.split('\n')
  const stepIndices: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (/^(?:Step\s+\d+[:.)]|\d+[.)])\s+/i.test(lines[i]!.trim())) {
      stepIndices.push(i)
    }
  }
  if (stepIndices.length >= 2) {
    const steps: string[] = []
    if (stepIndices[0]! > 0) {
      steps.push(lines.slice(0, stepIndices[0]!).join('\n').trim())
    }
    for (let k = 0; k < stepIndices.length; k++) {
      const s = stepIndices[k]!
      const e = k + 1 < stepIndices.length ? stepIndices[k + 1]! : lines.length
      steps.push(lines.slice(s, e).join('\n').trim())
    }
    return { steps: steps.filter(Boolean), hasSteps: true }
  }
  return { steps: [normalized], hasSteps: false }
}
