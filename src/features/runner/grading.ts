import type { AttemptRecord, ItemState, Mode, Snapshot } from '../../domain/models.ts'
import { flag, marks } from '../../domain/rules.ts'
import { localDay } from '../../utils/dates.ts'

export function gradeItem(
  sessionId: string,
  ordinal: number,
  mode: Mode,
  item: ItemState,
  snapshot: Snapshot,
  penaltyHundredths: number,
  gradedAt: number,
): AttemptRecord {
  const correct: boolean | null =
    item.choice === null ? null : item.choice === snapshot.row.answerIndex
  const effectivePenalty = mode === 'mock' || mode === 'custom' ? penaltyHundredths : 0
  return {
    sessionId,
    ordinal,
    mode,
    ref: item.ref,
    subtopic: snapshot.row.subtopic,
    choice: item.choice,
    correct,
    confidence: item.confidence,
    activeMs: Math.max(0, Math.round(item.activeMs)),
    targetMs: item.targetMs,
    flag: flag(correct, Math.max(0, Math.round(item.activeMs)), item.targetMs),
    marksHundredths: marks(correct, effectivePenalty),
    gradedAt,
    day: localDay(gradedAt),
  }
}
