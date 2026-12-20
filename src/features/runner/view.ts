import type { Question, Snapshot } from '../../domain/models.ts'

/** Runtime-redacted prompt omitting answer, answerIndex, and explanation completely. */
export type Prompt = Omit<Question, 'answer' | 'answerIndex' | 'explanation'>

export function toRedactedPrompt(row: Question): Prompt {
  return {
    id: row.id,
    section: row.section,
    topic: row.topic,
    difficulty: row.difficulty,
    subtopic: row.subtopic,
    question: row.question,
    options: [row.options[0], row.options[1], row.options[2], row.options[3]],
  }
}

export function buildRedactedMap(snapshots: readonly Snapshot[]): Map<string, Prompt> {
  const map = new Map<string, Prompt>()
  for (const s of snapshots) {
    map.set(`${s.ref.id}:${s.ref.sha256}`, toRedactedPrompt(s.row))
  }
  return map
}

export interface FeedbackView {
  correctIndex: 0 | 1 | 2 | 3
  correctAnswer: string
  explanation: string
}

export function toFeedbackView(snapshot: Snapshot): FeedbackView {
  return {
    correctIndex: snapshot.row.answerIndex,
    correctAnswer: snapshot.row.answer,
    explanation: snapshot.row.explanation,
  }
}
