import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/store/db.ts'
import { exportBackup, markBackupExported, MAX_BACKUP_BYTES, resetAllProgress, validateBackupPayload } from '../src/store/backup.ts'
import { saveProfile } from '../src/store/profile.ts'

describe('backup validation, rejection, and export metadata safety', () => {
  beforeEach(async () => {
    await resetAllProgress()
  })

  it('rejects malformed JSON, unknown schema versions, oversized payloads, and invalid dates', () => {
    expect(validateBackupPayload('{not-json', null).valid).toBe(false)

    const unknownSchema = validateBackupPayload(
      JSON.stringify({ schema: 99, version: 'a'.repeat(64), exportedAt: Date.now() }),
      null,
    )
    expect(unknownSchema.valid).toBe(false)
    expect(unknownSchema.errors.join(' ')).toMatch(/schema|version/i)

    const oversized = ' '.repeat(MAX_BACKUP_BYTES + 1)
    expect(validateBackupPayload(oversized, null).valid).toBe(false)

    const badDate = validateBackupPayload(
      JSON.stringify({
        schema: 4,
        version: 'a'.repeat(64),
        exportedAt: Date.now(),
        settings: {
          id: 'settings',
          theme: 'light',
          fontPercent: 100,
          dailyGoal: 20,
          targetsSec: { easy: 45, medium: 60, hard: 90 },
          timerAlerts: true,
          shortcuts: true,
          reduceMotion: false,
        },
        sessions: [],
        attempts: [
          {
            sessionId: 'missing',
            ordinal: 0,
            mode: 'practice',
            ref: { id: 'q1', topicKey: 'q-0000000000000001', difficulty: 'easy', sha256: 'a'.repeat(64) },
            subtopic: 'Basic',
            choice: 0,
            correct: true,
            confidence: null,
            activeMs: 1000,
            targetMs: 45000,
            flag: 'Fast & Right',
            marksHundredths: 100,
            gradedAt: Date.now(),
            day: '2026-99-99',
          },
        ],
        bookmarks: [],
        notes: [],
        queue: [],
        snapshots: [],
      }),
      null,
    )
    expect(badDate.valid).toBe(false)
  })

  it('does not update lastBackupAt until markBackupExported is explicitly called', async () => {
    await saveProfile({ name: 'Mayur', lastBackupAt: null, onboardingCompleted: true })
    await exportBackup()
    expect((await db.profile.get('profile'))?.lastBackupAt).toBeNull()
    await markBackupExported()
    expect(typeof (await db.profile.get('profile'))?.lastBackupAt).toBe('number')
  })

  it('rejects duplicate bookmarks and preserves existing data when validation fails', async () => {
    await saveProfile({ name: 'Existing Student', onboardingCompleted: true })
    const dup = validateBackupPayload(
      JSON.stringify({
        schema: 4,
        version: 'a'.repeat(64),
        exportedAt: Date.now(),
        settings: {
          id: 'settings',
          theme: 'light',
          fontPercent: 100,
          dailyGoal: 20,
          targetsSec: { easy: 45, medium: 60, hard: 90 },
          timerAlerts: true,
          shortcuts: true,
          reduceMotion: false,
        },
        sessions: [],
        attempts: [],
        bookmarks: [
          { ref: { id: 'q1', topicKey: 'q-0000000000000001', difficulty: 'easy', sha256: 'a'.repeat(64) }, createdAt: 1 },
          { ref: { id: 'q1', topicKey: 'q-0000000000000001', difficulty: 'easy', sha256: 'a'.repeat(64) }, createdAt: 2 },
        ],
        notes: [],
        queue: [],
        snapshots: [],
      }),
      null,
    )
    expect(dup.valid).toBe(false)
    expect((await db.profile.get('profile'))?.name).toBe('Existing Student')
  })
})
