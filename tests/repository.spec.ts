import { beforeEach, describe, expect, it } from 'vitest'
import type { Snapshot } from '../src/domain/models.ts'
import { db } from '../src/store/db.ts'
import { checkPracticeItem, createSession, submitSession } from '../src/store/repository.ts'
import { resetAllProgress } from '../src/store/backup.ts'
import { toRedactedPrompt } from '../src/features/runner/view.ts'

const sha = 'b'.repeat(64)

function mkSnap(id: string, answerIndex: 0 | 1 | 2 | 3): Snapshot {
  const options: [string, string, string, string] = ['10', '20', '30', '40']
  return {
    ref: { id, topicKey: 'q-0000000000000001', difficulty: 'easy', sha256: sha },
    row: {
      id,
      section: 'Quantitative Aptitude',
      topic: 'Percentage',
      difficulty: 'easy',
      subtopic: 'Basic',
      question: `Question ${id}`,
      options,
      answer: options[answerIndex],
      answerIndex,
      explanation: 'Step-by-step test explanation.',
    },
  }
}

describe('repository & redaction', () => {
  beforeEach(async () => {
    await resetAllProgress()
  })

  it('physically omits answer, answerIndex, and explanation in Prompt', () => {
    const p = toRedactedPrompt(mkSnap('q1', 1).row)
    expect('answer' in p).toBe(false)
    expect('answerIndex' in p).toBe(false)
    expect('explanation' in p).toBe(false)
  })

  it('grades practice once, queues wrong answers, and prevents duplicate attempts', async () => {
    const snaps = [mkSnap('q1', 1), mkSnap('q2', 0)]
    const sess = await createSession({
      mode: 'practice',
      label: 'Test Practice',
      version: 'c'.repeat(64),
      pools: [],
      shuffled: false,
      snapshots: snaps,
      durationMinutes: null,
      penaltyHundredths: 0,
    })

    // Wrong answer on q1
    const r1 = await checkPracticeItem(sess.id, 0, 12_000, 0, 'medium')
    expect(r1.attempt.correct).toBe(false)
    // Duplicate check returns existing attempt
    const r1dup = await checkPracticeItem(sess.id, 0, 99_000, 1, 'high')
    expect(r1dup.attempt.correct).toBe(false)

    const queued = await db.queue.get('q1')
    expect(queued?.streak).toBe(0)

    // Submit with q2 blank -> marks should be 0, q2 not queued
    await submitSession(sess.id, 'manual')
    const allAttempts = await db.attempts.where('sessionId').equals(sess.id).toArray()
    expect(allAttempts).toHaveLength(2)
    expect(await db.queue.get('q2')).toBeUndefined()
  })

  it('applies exact negative marking in mock sessions', async () => {
    const snaps = [mkSnap('m1', 0), mkSnap('m2', 1), mkSnap('m3', 2), mkSnap('m4', 3), mkSnap('m5', 0)]
    const sess = await createSession({
      mode: 'mock',
      label: 'Mini Mock',
      version: 'c'.repeat(64),
      pools: [],
      shuffled: false,
      snapshots: snaps,
      durationMinutes: 10,
      penaltyHundredths: 25,
    })
    await db.sessions.update(sess.id, {
      items: sess.items.map((it, i) => ({
        ...it,
        choice: i < 3 ? it.ref.id === 'm1' ? 0 : i === 1 ? 1 : 2 : i === 3 ? 0 : null,
      })),
    })
    await submitSession(sess.id, 'manual')
    const attempts = await db.attempts.where('sessionId').equals(sess.id).toArray()
    const totalMarks = attempts.reduce((s, a) => s + a.marksHundredths, 0)
    // 3 right (+300), 1 wrong (-25), 1 blank (0) => 275 hundredths = 2.75
    expect(totalMarks).toBe(275)
  })
})
