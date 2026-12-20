import { beforeEach, describe, expect, it } from 'vitest'
import type { AttemptRecord, Snapshot } from '../src/domain/models.ts'
import { db } from '../src/store/db.ts'
import { DEFAULT_PROFILE, getInitials, saveMistakeTag, saveProfile } from '../src/store/profile.ts'
import { exportBackup, resetAllProgress, restoreBackup, validateBackupPayload } from '../src/store/backup.ts'
import { checkPracticeItem, createSession, submitSession } from '../src/store/repository.ts'
import { evaluateAchievements } from '../src/features/achievements/achievements.ts'
import { daysUntilLocalDate, getGreeting } from '../src/utils/dates.ts'

const sha = 'd'.repeat(64)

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
      question: `Sample Q ${id}`,
      options,
      answer: options[answerIndex],
      answerIndex,
      explanation: 'Test explanation.',
    },
  }
}

describe('profile, mistake notebook, achievements & BackupV4 compatibility', () => {
  beforeEach(async () => {
    await resetAllProgress()
  })

  it('computes clean initials, greeting, and exam countdown', () => {
    expect(getInitials('Sakshi Sharma')).toBe('SS')
    expect(getInitials('Rohan')).toBe('RO')
    expect(getInitials('')).toBe('ST')
    expect(getGreeting(new Date(2026, 11, 20, 9, 0))).toBe('Good morning')
    expect(getGreeting(new Date(2026, 11, 20, 14, 0))).toBe('Good afternoon')
    expect(getGreeting(new Date(2026, 11, 20, 20, 0))).toBe('Good evening')
    expect(daysUntilLocalDate('2026-12-25', '2026-12-20')).toBe(5)
  })

  it('persists profile, mistake tags, dailyPlans, and customPresets through BackupV4 export and restore', async () => {
    await saveProfile({ name: 'Sakshi', goal: 'cdac-campus', examDate: '2027-01-15', weeklyGoal: 120, onboardingCompleted: true })
    await db.dailyPlans.put({
      day: '2026-12-20',
      catalogVersion: 'e'.repeat(64),
      goalAtFreeze: 15,
      slots: [
        {
          id: 'q-2026-12-20-q-0000000000000001',
          kind: 'new-topic',
          topicKey: 'q-0000000000000001',
          difficulty: 'easy',
          reason: 'Unstarted topic.',
          targetCount: 8,
          createdAt: Date.now(),
        },
      ],
      updatedAt: Date.now(),
    })
    await db.customPresets.put({
      id: 'preset-1',
      name: 'My Quant Sprint',
      quantKeys: ['q-0000000000000001'],
      reasonKeys: [],
      quantCount: 15,
      reasonCount: 0,
      levels: ['medium', 'hard'],
      durationMinutes: 20,
      penaltyText: '0.25',
      shuffle: true,
      preferUnattempted: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })

    const sess = await createSession({
      mode: 'practice',
      label: 'Pct Drill',
      version: 'e'.repeat(64),
      pools: [],
      shuffled: false,
      snapshots: [mkSnap('x1', 1)],
      durationMinutes: null,
      penaltyHundredths: 0,
    })
    await checkPracticeItem(sess.id, 0, 8000, 0, 'low')
    await saveMistakeTag('x1', 'calculation')
    await submitSession(sess.id, 'manual')

    const { backup } = await exportBackup()
    expect(backup.schema).toBe(4)
    expect(backup.profile?.name).toBe('Sakshi')
    expect(backup.mistakeTags).toHaveLength(1)
    expect(backup.dailyPlans).toHaveLength(1)
    expect(backup.customPresets).toHaveLength(1)

    const report = validateBackupPayload(JSON.stringify(backup), null)
    expect(report.valid).toBe(true)
    expect(report.counts?.mistakeTags).toBe(1)
    expect(report.counts?.dailyPlans).toBe(1)
    expect(report.counts?.customPresets).toBe(1)

    await resetAllProgress()
    expect(await db.profile.get('profile')).toBeUndefined()
    expect(await db.dailyPlans.count()).toBe(0)
    expect(await db.customPresets.count()).toBe(0)

    await restoreBackup(report.backup!)
    expect((await db.profile.get('profile'))?.name).toBe('Sakshi')
    expect((await db.mistakeTags.get('x1'))?.category).toBe('calculation')
    expect((await db.dailyPlans.get('2026-12-20'))?.goalAtFreeze).toBe(15)
    expect((await db.customPresets.get('preset-1'))?.name).toBe('My Quant Sprint')
  })

  it('accepts legacy schema-3 backup payloads seamlessly', async () => {
    const v3 = JSON.stringify({
      schema: 3,
      version: 'e'.repeat(64),
      exportedAt: Date.now(),
      settings: {
        id: 'settings',
        theme: 'system',
        fontPercent: 100,
        dailyGoal: 15,
        targetsSec: { easy: 45, medium: 60, hard: 90 },
        timerAlerts: true,
        shortcuts: true,
        reduceMotion: false,
      },
      profile: {
        ...DEFAULT_PROFILE,
        name: 'Meera',
        onboardingCompleted: true,
      },
      dailyPlans: [],
      sessions: [],
      attempts: [],
      bookmarks: [],
      notes: [],
      queue: [],
      snapshots: [],
    })
    const res = validateBackupPayload(v3, null)
    expect(res.valid).toBe(true)
    expect(res.backup?.schema).toBe(3)
    await restoreBackup(res.backup!)
    expect((await db.profile.get('profile'))?.name).toBe('Meera')
  })

  it('accepts legacy schema-1 backup payloads seamlessly', async () => {
    const v1 = JSON.stringify({
      schema: 1,
      version: 'e'.repeat(64),
      exportedAt: Date.now(),
      settings: {
        id: 'settings',
        theme: 'dark',
        fontPercent: 100,
        dailyGoal: 20,
        targetsSec: { easy: 45, medium: 60, hard: 90 },
        timerAlerts: true,
        shortcuts: true,
        reduceMotion: false,
      },
      sessions: [],
      attempts: [],
      bookmarks: [],
      notes: [],
      queue: [],
      snapshots: [],
    })
    const res = validateBackupPayload(v1, null)
    expect(res.valid).toBe(true)
    expect(res.backup?.schema).toBe(1)
    await restoreBackup(res.backup!)
    expect((await db.settings.get('settings'))?.theme).toBe('dark')
  })

  it('accepts legacy schema-2 backup payloads seamlessly', async () => {
    const v2 = JSON.stringify({
      schema: 2,
      version: 'e'.repeat(64),
      exportedAt: Date.now(),
      settings: {
        id: 'settings',
        theme: 'light',
        fontPercent: 112,
        dailyGoal: 12,
        targetsSec: { easy: 45, medium: 60, hard: 90 },
        timerAlerts: true,
        shortcuts: true,
        reduceMotion: false,
      },
      profile: {
        ...DEFAULT_PROFILE,
        name: 'Rohan',
        onboardingCompleted: true,
      },
      mistakeTags: [{ questionId: 'm1', category: 'misread', updatedAt: Date.now() }],
      sessions: [],
      attempts: [],
      bookmarks: [],
      notes: [],
      queue: [],
      snapshots: [],
    })
    const res = validateBackupPayload(v2, null)
    expect(res.valid).toBe(true)
    expect(res.backup?.schema).toBe(2)
    await restoreBackup(res.backup!)
    expect((await db.profile.get('profile'))?.name).toBe('Rohan')
    expect((await db.mistakeTags.get('m1'))?.category).toBe('misread')
  })

  it('unlocks First Step achievement only after real submitted session', () => {
    const empty = evaluateAchievements(null, [], [], [])
    expect(empty.find(a => a.id === 'first-step')?.unlocked).toBe(false)

    const att: AttemptRecord = {
      sessionId: 's1',
      ordinal: 0,
      mode: 'practice',
      ref: { id: 'q1', topicKey: 'q-0000000000000001', difficulty: 'easy', sha256: sha },
      subtopic: 'Basic',
      choice: 1,
      correct: true,
      confidence: 'high',
      activeMs: 5000,
      targetMs: 45000,
      flag: 'Fast & Right',
      marksHundredths: 100,
      gradedAt: Date.now(),
      day: '2026-12-20',
    }
    const done = evaluateAchievements(
      null,
      [
        {
          id: 's1',
          version: 'e'.repeat(64),
          revision: 1,
          mode: 'practice',
          label: 'Done',
          status: 'submitted',
          pools: [],
          shuffled: false,
          items: [{ ref: att.ref, visited: true, marked: false, choice: 1, confidence: 'high', checkedAt: att.gradedAt, activeMs: 5000, targetMs: 45000 }],
          cursor: 0,
          createdAt: att.gradedAt,
          startedAt: att.gradedAt,
          deadlineAt: null,
          lastSavedAt: att.gradedAt,
          submittedAt: att.gradedAt,
          finish: 'manual',
          hiddenCount: 0,
          penaltyHundredths: 0,
          alertsFired: [],
        },
      ],
      [att],
      [],
    )
    expect(done.find(a => a.id === 'first-step')?.unlocked).toBe(true)
    expect(DEFAULT_PROFILE.onboardingCompleted).toBe(false)
  })
})
