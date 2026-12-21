import { z } from 'zod'
import type { BackupV1, Manifest } from '../domain/models.ts'
import type { BackupV2, BackupV3, BackupV4, MistakeTag, SavedTestPreset, StoredDailyPlan, StudentProfile } from '../domain/extended.ts'
import { BackupV1Schema, isValidLocalDate } from '../domain/schemas.ts'
import { flag, marks } from '../domain/rules.ts'
import { localDay } from '../utils/dates.ts'
import { db } from './db.ts'
import {
  applyPreferencesToDOM,
  broadcastSync,
  clearPrefsMirror,
  DEFAULT_SETTINGS,
  writePrefsMirror,
} from './preferences.ts'
import { ensureControl } from './repository.ts'

export const MAX_BACKUP_BYTES = 25 * 1024 * 1024

function exceedsMaxBackupBytes(rawText: string): boolean {
  if (rawText.length > MAX_BACKUP_BYTES) return true
  if (rawText.length * 3 <= MAX_BACKUP_BYTES) return false
  return new TextEncoder().encode(rawText).byteLength > MAX_BACKUP_BYTES
}

const MistakeTagSchema = z.object({
  questionId: z.string().min(1),
  category: z.enum(['conceptual', 'calculation', 'misread', 'time-pressure', 'guessing']),
  updatedAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
}).strict()

const ProfileSchema = z.object({
  id: z.literal('profile'),
  name: z.string().max(48),
  goal: z.enum(['cdac-campus', 'service-it', 'product-roles', 'speed-accuracy']),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isValidLocalDate, 'Invalid calendar date').nullable(),
  preferredDifficulty: z.enum(['easy', 'medium', 'hard']),
  weeklyGoal: z.number().int().min(5).max(1000),
  onboardingCompleted: z.boolean(),
  sidebarCollapsed: z.boolean(),
  lastBackupAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  updatedAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
}).strict()

const PlanSlotSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['revision', 'weak-topic', 'new-topic']),
  topicKey: z.string().min(1).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  reason: z.string(),
  targetCount: z.number().int().min(0).max(200),
  createdAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
}).strict()

const StoredDailyPlanSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isValidLocalDate, 'Invalid calendar date'),
  catalogVersion: z.string().min(1),
  goalAtFreeze: z.number().int().min(1).max(200),
  slots: z.array(PlanSlotSchema),
  updatedAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
}).strict()

const BackupV2Schema = BackupV1Schema.omit({ schema: true }).extend({
  schema: z.literal(2),
  profile: ProfileSchema.optional(),
  mistakeTags: z.array(MistakeTagSchema).optional(),
}).strict()

const SavedTestPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(60),
  quantKeys: z.array(z.string()),
  reasonKeys: z.array(z.string()),
  quantCount: z.number().int().min(0).max(200),
  reasonCount: z.number().int().min(0).max(200),
  levels: z.array(z.enum(['easy', 'medium', 'hard'])).min(1),
  durationMinutes: z.number().int().min(1).max(240),
  penaltyText: z.string().min(1),
  shuffle: z.boolean(),
  preferUnattempted: z.boolean(),
  createdAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  updatedAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
}).strict()

const BackupV3Schema = BackupV1Schema.omit({ schema: true }).extend({
  schema: z.literal(3),
  profile: ProfileSchema.optional(),
  mistakeTags: z.array(MistakeTagSchema).optional(),
  dailyPlans: z.array(StoredDailyPlanSchema).optional(),
}).strict()

const BackupV4Schema = BackupV1Schema.omit({ schema: true }).extend({
  schema: z.literal(4),
  profile: ProfileSchema.optional(),
  mistakeTags: z.array(MistakeTagSchema).optional(),
  dailyPlans: z.array(StoredDailyPlanSchema).optional(),
  customPresets: z.array(SavedTestPresetSchema).optional(),
}).strict()

export type AnyBackup = BackupV1 | BackupV2 | BackupV3 | BackupV4

export async function exportBackup(): Promise<{ blob: Blob; filename: string; backup: BackupV4 }> {
  const control = await ensureControl()
  const openTimed = await db.sessions
    .where('status')
    .anyOf('active', 'paused')
    .filter(s => s.status === 'active' && s.deadlineAt !== null)
    .first()
  if (openTimed) {
    throw new Error('Finish your active timed session before exporting a backup.')
  }
  const now = Date.now()
  const backup = await db.transaction(
    'r',
    [
      db.settings,
      db.sessions,
      db.attempts,
      db.bookmarks,
      db.notes,
      db.queue,
      db.snapshots,
      db.profile,
      db.mistakeTags,
      db.dailyPlans,
      db.customPresets,
    ],
    async () => {
      const settings = (await db.settings.get('settings')) ?? DEFAULT_SETTINGS
      const sessions = await db.sessions.toArray()
      const attempts = await db.attempts.toArray()
      const bookmarks = await db.bookmarks.toArray()
      const notes = await db.notes.toArray()
      const queue = await db.queue.toArray()
      const snapshots = await db.snapshots.toArray()
      const profile: StudentProfile | undefined = await db.profile.get('profile')
      const mistakeTags: MistakeTag[] = await db.mistakeTags.toArray()
      const dailyPlans: StoredDailyPlan[] = await db.dailyPlans.toArray()
      const customPresets: SavedTestPreset[] = await db.customPresets.toArray()

      return {
        schema: 4 as const,
        version: control.catalogVersion ?? '0'.repeat(64),
        exportedAt: now,
        settings,
        sessions,
        attempts,
        bookmarks,
        notes,
        queue,
        snapshots,
        ...(profile ? { profile } : {}),
        ...(mistakeTags.length ? { mistakeTags } : {}),
        ...(dailyPlans.length ? { dailyPlans } : {}),
        ...(customPresets.length ? { customPresets } : {}),
      }
    },
  )
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' })
  const filename = `ccpp-progress-${localDay(backup.exportedAt)}.json`
  return { blob, filename, backup }
}

export async function markBackupExported(): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.profile, async () => {
    const existing = await db.profile.get('profile')
    if (existing) {
      await db.profile.put({ ...existing, lastBackupAt: now, updatedAt: now })
    }
  })
  broadcastSync('backup-exported')
}

export interface BackupValidationReport {
  valid: boolean
  errors: string[]
  warnings: string[]
  backup?: AnyBackup
  counts?: {
    sessions: number
    attempts: number
    bookmarks: number
    notes: number
    queue: number
    snapshots: number
    mistakeTags: number
    dailyPlans: number
    customPresets: number
  }
  changedDigestCount?: number
}

export function validateBackupPayload(rawText: string, currentManifest: Manifest | null): BackupValidationReport {
  if (exceedsMaxBackupBytes(rawText)) {
    return {
      valid: false,
      errors: [`Backup file exceeds maximum allowed size (${Math.round(MAX_BACKUP_BYTES / (1024 * 1024))} MB).`],
      warnings: [],
    }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch (e) {
    return { valid: false, errors: [`Invalid JSON: ${e instanceof Error ? e.message : 'parse error'}`], warnings: [] }
  }

  const schemaNum =
    typeof parsed === 'object' && parsed !== null && 'schema' in parsed
      ? (parsed as { schema: unknown }).schema
      : undefined

  let b: AnyBackup
  if (schemaNum === 4) {
    const res = BackupV4Schema.safeParse(parsed)
    if (!res.success) {
      return {
        valid: false,
        errors: res.error.issues.slice(0, 10).map(i => `${i.path.join('.') || 'root'}: ${i.message}`),
        warnings: [],
      }
    }
    b = res.data as BackupV4
  } else if (schemaNum === 3) {
    const res = BackupV3Schema.safeParse(parsed)
    if (!res.success) {
      return {
        valid: false,
        errors: res.error.issues.slice(0, 10).map(i => `${i.path.join('.') || 'root'}: ${i.message}`),
        warnings: [],
      }
    }
    b = res.data as BackupV3
  } else if (schemaNum === 2) {
    const res = BackupV2Schema.safeParse(parsed)
    if (!res.success) {
      return {
        valid: false,
        errors: res.error.issues.slice(0, 10).map(i => `${i.path.join('.') || 'root'}: ${i.message}`),
        warnings: [],
      }
    }
    b = res.data as BackupV2
  } else if (schemaNum === 1) {
    const res = BackupV1Schema.safeParse(parsed)
    if (!res.success) {
      return {
        valid: false,
        errors: res.error.issues.slice(0, 10).map(i => `${i.path.join('.') || 'root'}: ${i.message}`),
        warnings: [],
      }
    }
    b = res.data as BackupV1
  } else {
    return {
      valid: false,
      errors: [`Unsupported backup schema version: ${String(schemaNum)} (expected 1, 2, 3, or 4)`],
      warnings: [],
    }
  }

  const errors: string[] = []
  const warnings: string[] = []

  const checkUnique = (label: string, keys: Iterable<string>) => {
    const seen = new Set<string>()
    for (const k of keys) {
      if (seen.has(k)) errors.push(`Duplicate ${label} ${k}`)
      seen.add(k)
    }
  }
  checkUnique('bookmark', b.bookmarks.map(bm => bm.ref.id))
  checkUnique('note', b.notes.map(n => n.ref.id))
  checkUnique('queue item', b.queue.map(q => q.ref.id))
  if (b.schema === 2 || b.schema === 3 || b.schema === 4) {
    if (b.mistakeTags) checkUnique('mistake tag', b.mistakeTags.map(mt => mt.questionId))
  }
  if (b.schema === 3 || b.schema === 4) {
    if (b.dailyPlans) checkUnique('daily plan', b.dailyPlans.map(dp => dp.day))
  }
  if (b.schema === 4) {
    if (b.customPresets) checkUnique('custom preset', b.customPresets.map(cp => cp.id))
  }

  const snapMap = new Map<string, typeof b.snapshots[number]>()
  for (const s of b.snapshots) {
    const key = `${s.ref.id}#${s.ref.sha256}`
    if (snapMap.has(key)) errors.push(`Duplicate snapshot ${key}`)
    snapMap.set(key, s)
  }

  const sessMap = new Map<string, typeof b.sessions[number]>()
  let activePausedUntimedCount = 0
  let activePausedTimedCount = 0
  for (const s of b.sessions) {
    if (sessMap.has(s.id)) errors.push(`Duplicate session ${s.id}`)
    sessMap.set(s.id, s)
    if (s.status === 'submitted' && s.submittedAt === null) {
      errors.push(`Submitted session ${s.id} is missing submittedAt`)
    } else if (s.status !== 'submitted' && s.submittedAt !== null) {
      errors.push(`Open session ${s.id} must not have submittedAt`)
    }
    if (s.status === 'active' || s.status === 'paused') {
      if (s.deadlineAt === null) activePausedUntimedCount++
      else activePausedTimedCount++
    }
    const seenItemIds = new Set<string>()
    for (const item of s.items) {
      if (seenItemIds.has(item.ref.id)) {
        errors.push(`Duplicate question ${item.ref.id} in session ${s.id}`)
      }
      seenItemIds.add(item.ref.id)
      const k = `${item.ref.id}#${item.ref.sha256}`
      if (!snapMap.has(k)) errors.push(`Missing snapshot ${k} for session ${s.id}`)
    }
  }
  if (activePausedUntimedCount > 1) {
    errors.push(`Expected at most 1 open untimed session, found ${activePausedUntimedCount}`)
  }
  if (activePausedTimedCount > 1) {
    errors.push(`Expected at most 1 open timed session, found ${activePausedTimedCount}`)
  }

  const seenAttempt = new Set<string>()
  for (const a of b.attempts) {
    const ak = `${a.sessionId}#${a.ordinal}`
    if (seenAttempt.has(ak)) errors.push(`Duplicate attempt ${ak}`)
    seenAttempt.add(ak)
    const sess = sessMap.get(a.sessionId)
    if (!sess) {
      errors.push(`Attempt ${ak} references missing session`)
      continue
    }
    if (a.ordinal >= sess.items.length) {
      errors.push(`Attempt ${ak} ordinal out of bounds for session ${sess.id}`)
      continue
    }
    const sessItem = sess.items[a.ordinal]!
    if (
      a.ref.id !== sessItem.ref.id ||
      a.ref.topicKey !== sessItem.ref.topicKey ||
      a.ref.difficulty !== sessItem.ref.difficulty ||
      a.ref.sha256 !== sessItem.ref.sha256
    ) {
      errors.push(`Attempt ${ak}: ref does not match session item`)
    }
    if (a.mode !== sess.mode) {
      errors.push(`Attempt ${ak}: mode=${a.mode} mismatches session mode=${sess.mode}`)
    }
    const snap = snapMap.get(`${a.ref.id}#${a.ref.sha256}`)
    if (!snap) {
      errors.push(`Attempt ${ak} references missing snapshot`)
      continue
    }
    const expectedCorrect = a.choice === null ? null : a.choice === snap.row.answerIndex
    if (a.correct !== expectedCorrect) {
      errors.push(`Attempt ${ak}: stored correct=${a.correct} mismatches snapshot`)
    }
    const expectedFlag = flag(expectedCorrect, a.activeMs, a.targetMs)
    if (a.flag !== expectedFlag) {
      errors.push(`Attempt ${ak}: stored flag=${a.flag} != ${expectedFlag}`)
    }
    const effPenalty = a.mode === 'mock' || a.mode === 'custom' ? sess.penaltyHundredths : 0
    const expectedMarks = marks(expectedCorrect, effPenalty)
    if (a.marksHundredths !== expectedMarks) {
      errors.push(`Attempt ${ak}: stored marks=${a.marksHundredths} != ${expectedMarks}`)
    }
  }

  let changedDigestCount = 0
  if (currentManifest) {
    const digestMap = new Map<string, string>()
    for (const t of currentManifest.topics) {
      for (const f of t.files) {
        digestMap.set(`${t.key}:${f.difficulty}`, f.sha256)
      }
    }
    for (const s of b.snapshots) {
      const curSha = digestMap.get(`${s.ref.topicKey}:${s.ref.difficulty}`)
      if (curSha && curSha !== s.ref.sha256) changedDigestCount++
    }
    if (b.version !== currentManifest.version) {
      warnings.push(
        `Backup was exported on an older question release. Saved snapshots remain readable.`,
      )
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors: errors.slice(0, 12), warnings }
  }

  return {
    valid: true,
    errors: [],
    warnings,
    backup: b,
    counts: {
      sessions: b.sessions.length,
      attempts: b.attempts.length,
      bookmarks: b.bookmarks.length,
      notes: b.notes.length,
      queue: b.queue.length,
      snapshots: b.snapshots.length,
      mistakeTags: b.schema === 2 || b.schema === 3 || b.schema === 4 ? (b.mistakeTags?.length ?? 0) : 0,
      dailyPlans: b.schema === 3 || b.schema === 4 ? (b.dailyPlans?.length ?? 0) : 0,
      customPresets: b.schema === 4 ? (b.customPresets?.length ?? 0) : 0,
    },
    changedDigestCount,
  }
}

export async function restoreBackup(backup: AnyBackup): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.meta,
      db.settings,
      db.sessions,
      db.attempts,
      db.bookmarks,
      db.notes,
      db.queue,
      db.snapshots,
      db.progress,
      db.openedFiles,
      db.profile,
      db.mistakeTags,
      db.dailyPlans,
      db.customPresets,
    ],
    async () => {
      const control = await db.meta.get('control')
      const nextGen = (control && 'generation' in control ? control.generation : 1) + 1
      const allMeta = await db.meta.toArray()
      for (const m of allMeta) {
        if (m.key.startsWith('writer:')) {
          await db.meta.delete(m.key)
        }
      }
      await Promise.all([
        db.sessions.clear(),
        db.attempts.clear(),
        db.bookmarks.clear(),
        db.notes.clear(),
        db.queue.clear(),
        db.snapshots.clear(),
        db.progress.clear(),
        db.openedFiles.clear(),
        db.profile.clear(),
        db.mistakeTags.clear(),
        db.dailyPlans.clear(),
        db.customPresets.clear(),
      ])
      await db.settings.put(backup.settings)
      if (backup.snapshots.length) await db.snapshots.bulkPut(backup.snapshots)
      if (backup.sessions.length) await db.sessions.bulkPut(backup.sessions)
      if (backup.attempts.length) await db.attempts.bulkPut(backup.attempts)
      if (backup.bookmarks.length) await db.bookmarks.bulkPut(backup.bookmarks)
      if (backup.notes.length) await db.notes.bulkPut(backup.notes)
      if (backup.queue.length) await db.queue.bulkPut(backup.queue)
      if (backup.schema === 2 || backup.schema === 3 || backup.schema === 4) {
        if (backup.profile) await db.profile.put(backup.profile)
        if (backup.mistakeTags?.length) await db.mistakeTags.bulkPut(backup.mistakeTags)
      }
      if ((backup.schema === 3 || backup.schema === 4) && backup.dailyPlans?.length) {
        await db.dailyPlans.bulkPut(backup.dailyPlans)
      }
      if (backup.schema === 4 && backup.customPresets?.length) {
        await db.customPresets.bulkPut(backup.customPresets)
      }

      const openSession =
        backup.sessions.find(s => (s.status === 'active' || s.status === 'paused') && s.deadlineAt !== null) ??
        backup.sessions.find(s => s.status === 'active' || s.status === 'paused')
      const existingCatalogVersion =
        control && 'catalogVersion' in control && control.catalogVersion
          ? control.catalogVersion
          : null
      await db.meta.put({
        key: 'control',
        openId: openSession?.id ?? null,
        catalogVersion: existingCatalogVersion ?? backup.version,
        generation: nextGen,
        queueBackfilled: true,
        ...(control && 'catalogStoredAt' in control && control.catalogStoredAt
          ? { catalogStoredAt: control.catalogStoredAt }
          : {}),
      })
    },
  )
  applyPreferencesToDOM(backup.settings)
  writePrefsMirror(backup.settings)
  broadcastSync('backup-restored')
}

export async function resetAllProgress(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.meta,
      db.settings,
      db.sessions,
      db.attempts,
      db.bookmarks,
      db.notes,
      db.queue,
      db.snapshots,
      db.progress,
      db.openedFiles,
      db.profile,
      db.mistakeTags,
      db.dailyPlans,
      db.customPresets,
    ],
    async () => {
      const control = await db.meta.get('control')
      const nextGen = (control && 'generation' in control ? control.generation : 1) + 1
      const allMeta = await db.meta.toArray()
      for (const m of allMeta) {
        if (m.key.startsWith('writer:')) {
          await db.meta.delete(m.key)
        }
      }
      await Promise.all([
        db.sessions.clear(),
        db.attempts.clear(),
        db.bookmarks.clear(),
        db.notes.clear(),
        db.queue.clear(),
        db.snapshots.clear(),
        db.progress.clear(),
        db.openedFiles.clear(),
        db.profile.clear(),
        db.mistakeTags.clear(),
        db.dailyPlans.clear(),
        db.customPresets.clear(),
      ])
      await db.settings.put(DEFAULT_SETTINGS)
      await db.meta.put({
        key: 'control',
        openId: null,
        catalogVersion: control && 'catalogVersion' in control ? control.catalogVersion : null,
        generation: nextGen,
        queueBackfilled: true,
        ...(control && 'catalogStoredAt' in control && control.catalogStoredAt
          ? { catalogStoredAt: control.catalogStoredAt }
          : {}),
      })
    },
  )
  clearPrefsMirror()
  applyPreferencesToDOM(DEFAULT_SETTINGS)
  broadcastSync('reset')
}
