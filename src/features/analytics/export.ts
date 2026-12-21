import type { AttemptRecord, Manifest } from '../../domain/models.ts'
import { csvSafeCell, optionLetter } from '../../utils/format.ts'
import { localDay } from '../../utils/dates.ts'

function formatCsvMarks(hundredths: number): string {
  if (!Number.isFinite(hundredths)) return '0'
  const num = hundredths / 100
  if (Number.isInteger(num)) return String(num)
  return num.toFixed(2).replace(/0$/, '')
}

export function buildAttemptsCsv(attempts: readonly AttemptRecord[], manifest: Manifest): string {
  const topicMap = new Map(manifest.topics.map(t => [t.key, t.topic]))
  const header = [
    'sessionId',
    'ordinal',
    'date',
    'mode',
    'topic',
    'subtopic',
    'difficulty',
    'choice',
    'outcome',
    'activeSec',
    'targetSec',
    'flag',
    'marks',
  ].map(csvSafeCell).join(',')

  const rows = attempts.map(a => {
    const outcome = a.correct === null ? 'Blank' : a.correct ? 'Correct' : 'Wrong'
    const choiceLabel = a.choice === null ? '' : optionLetter(a.choice)
    const textCells = [
      a.sessionId,
      a.ordinal + 1,
      a.day,
      a.mode,
      topicMap.get(a.ref.topicKey) ?? a.ref.topicKey,
      a.subtopic,
      a.ref.difficulty,
      choiceLabel,
      outcome,
      (a.activeMs / 1000).toFixed(1),
      (a.targetMs / 1000).toFixed(1),
      a.flag ?? '',
    ].map(csvSafeCell)
    // Keep marks as a plain ASCII numeric literal (no Unicode minus or formula-guard apostrophe)
    return [...textCells, formatCsvMarks(a.marksHundredths)].join(',')
  })

  return '\uFEFF' + [header, ...rows].join('\r\n') + '\r\n'
}

export function downloadCsv(csv: string, filename: string = `ccpp-report-${localDay()}.csv`): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
