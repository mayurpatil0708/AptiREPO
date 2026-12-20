export function formatMarks(hundredths: number): string {
  const sign = hundredths < 0 ? '−' : ''
  const abs = Math.abs(hundredths)
  const whole = Math.floor(abs / 100)
  const frac = abs % 100
  if (frac === 0) return `${sign}${whole}`
  return `${sign}${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}`
}

export function parsePenaltyToHundredths(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(trimmed)) return null
  const [wStr, fStr = ''] = trimmed.split('.')
  const whole = Number(wStr)
  const frac = Number(fStr.padEnd(2, '0'))
  const total = whole * 100 + frac
  if (!Number.isSafeInteger(total) || total < 0 || total > 100) return null
  return total
}

export function formatPct(num: number, den: number, decimals: number = 0): string {
  if (den <= 0) return '—'
  const val = (100 * num) / den
  return `${decimals === 0 ? Math.round(val) : val.toFixed(decimals)}%`
}

export function formatScore(val: number, decimals: number = 2): string {
  if (!Number.isFinite(val)) return '—'
  const fixed = val.toFixed(decimals)
  return fixed.replace(/\.00$/, '')
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
}

export function optionLetter(index: number): string {
  return ['A', 'B', 'C', 'D'][index] ?? String(index + 1)
}

export function diffLabel(d: string): string {
  return d === 'easy' ? 'Easy' : d === 'medium' ? 'Medium' : 'Hard'
}

export function modeLabel(m: string): string {
  switch (m) {
    case 'practice': return 'Practice'
    case 'revision': return 'Revision'
    case 'mock': return 'Full Mock'
    case 'custom': return 'Custom Test'
    default: return m
  }
}

export function csvSafeCell(value: unknown): string {
  const s = value == null ? '' : String(value)
  const trimmedStart = s.replace(/^\s+/, '')
  const neutralized = /^[=+\-@\t\r]/.test(trimmedStart) ? `'${s}` : s
  return `"${neutralized.replace(/"/g, '""')}"`
}
