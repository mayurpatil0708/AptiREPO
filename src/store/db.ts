import Dexie, { type EntityTable, type Table } from 'dexie'
import type {
  AttemptRecord,
  Bookmark,
  Difficulty,
  Manifest,
  Note,
  Snapshot,
  TestSession,
  TopicProgress,
  UserSettings,
  WrongQueueItem,
} from '../domain/models.ts'
import type { MistakeTag, SavedTestPreset, StoredDailyPlan, StudentProfile } from '../domain/extended.ts'

export type AuthUserId = 'mayur' | 'sakshi'

export function isValidAuthUserId(id: unknown): id is AuthUserId {
  return id === 'mayur' || id === 'sakshi'
}

export type DbBlockedReason = 'versionchange' | 'blocked'

const dbBlockedListeners = new Set<(reason: DbBlockedReason) => void>()

function emitDbBlocked(reason: DbBlockedReason): void {
  for (const listener of dbBlockedListeners) {
    try {
      listener(reason)
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeDbBlocked(listener: (reason: DbBlockedReason) => void): () => void {
  dbBlockedListeners.add(listener)
  return () => {
    dbBlockedListeners.delete(listener)
  }
}

export interface MetaControlRow {
  key: 'control'
  openId: string | null
  catalogVersion: string | null
  generation: number
  queueBackfilled?: boolean
  catalogStoredAt?: Record<string, number>
}

export interface MetaLeaseRow {
  key: string // writer:<sessionId>
  owner: string
  expiresAt: number
}

export type MetaRow = MetaControlRow | MetaLeaseRow

export interface OpenedFileRow {
  version: string
  topicKey: string
  difficulty: Difficulty
  lastOpenedAt: number
}

let activeUserId: AuthUserId | null = null

export function getActiveUserId(): AuthUserId | null {
  return activeUserId
}

export function getBasePath(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
  return new URL(base, document.baseURI).pathname
}

export function getAppScope(): string {
  const root = 'ccpp:' + encodeURIComponent(getBasePath())
  return activeUserId ? `${root}:${activeUserId}` : root
}

export class CcppDatabase extends Dexie {
  settings!: EntityTable<UserSettings, 'id'>
  meta!: Table<MetaRow, string>
  catalogs!: EntityTable<Manifest, 'version'>
  openedFiles!: Table<OpenedFileRow, [string, string, Difficulty]>
  sessions!: EntityTable<TestSession, 'id'>
  snapshots!: Table<Snapshot, [string, string]>
  attempts!: Table<AttemptRecord, [string, number]>
  bookmarks!: Table<Bookmark, string>
  notes!: Table<Note, string>
  queue!: Table<WrongQueueItem, string>
  progress!: EntityTable<TopicProgress, 'topicKey'>
  profile!: EntityTable<StudentProfile, 'id'>
  mistakeTags!: EntityTable<MistakeTag, 'questionId'>
  dailyPlans!: EntityTable<StoredDailyPlan, 'day'>
  customPresets!: EntityTable<SavedTestPreset, 'id'>

  constructor(name: string = getAppScope()) {
    super(name)
    this.version(1).stores({
      settings: 'id',
      meta: 'key',
      catalogs: 'version',
      openedFiles: '[version+topicKey+difficulty], lastOpenedAt',
      sessions: 'id, status, mode, submittedAt, [mode+submittedAt]',
      snapshots: '[ref.id+ref.sha256], ref.id',
      attempts: '[sessionId+ordinal], sessionId, ref.id, day, gradedAt, [ref.topicKey+gradedAt]',
      bookmarks: 'ref.id, createdAt',
      notes: 'ref.id, updatedAt',
      queue: 'ref.id, dueAt',
      progress: 'topicKey, mastery, lastAnsweredAt',
    })
    // Safe additive v2 migration preserving all existing v1 data intact
    this.version(2).stores({
      settings: 'id',
      meta: 'key',
      catalogs: 'version',
      openedFiles: '[version+topicKey+difficulty], lastOpenedAt',
      sessions: 'id, status, mode, submittedAt, [mode+submittedAt]',
      snapshots: '[ref.id+ref.sha256], ref.id',
      attempts: '[sessionId+ordinal], sessionId, ref.id, day, gradedAt, [ref.topicKey+gradedAt]',
      bookmarks: 'ref.id, createdAt',
      notes: 'ref.id, updatedAt',
      queue: 'ref.id, dueAt',
      progress: 'topicKey, mastery, lastAnsweredAt',
      profile: 'id',
      mistakeTags: 'questionId, category, updatedAt',
    })
    // Safe additive v3 migration adding stable persisted daily plans
    this.version(3).stores({
      settings: 'id',
      meta: 'key',
      catalogs: 'version',
      openedFiles: '[version+topicKey+difficulty], lastOpenedAt',
      sessions: 'id, status, mode, submittedAt, [mode+submittedAt]',
      snapshots: '[ref.id+ref.sha256], ref.id',
      attempts: '[sessionId+ordinal], sessionId, ref.id, day, gradedAt, [ref.topicKey+gradedAt]',
      bookmarks: 'ref.id, createdAt',
      notes: 'ref.id, updatedAt',
      queue: 'ref.id, dueAt',
      progress: 'topicKey, mastery, lastAnsweredAt',
      profile: 'id',
      mistakeTags: 'questionId, category, updatedAt',
      dailyPlans: 'day, catalogVersion',
    })
    // Safe additive v4 migration adding user-saved custom test presets
    this.version(4).stores({
      settings: 'id',
      meta: 'key',
      catalogs: 'version',
      openedFiles: '[version+topicKey+difficulty], lastOpenedAt',
      sessions: 'id, status, mode, submittedAt, [mode+submittedAt]',
      snapshots: '[ref.id+ref.sha256], ref.id',
      attempts: '[sessionId+ordinal], sessionId, ref.id, day, gradedAt, [ref.topicKey+gradedAt]',
      bookmarks: 'ref.id, createdAt',
      notes: 'ref.id, updatedAt',
      queue: 'ref.id, dueAt',
      progress: 'topicKey, mastery, lastAnsweredAt',
      profile: 'id',
      mistakeTags: 'questionId, category, updatedAt',
      dailyPlans: 'day, catalogVersion',
      customPresets: 'id, updatedAt',
    })
  }
}

function attachDbLifecycleHandlers(instance: CcppDatabase): CcppDatabase {
  instance.on('versionchange', () => {
    emitDbBlocked('versionchange')
  })
  instance.on('blocked', () => {
    emitDbBlocked('blocked')
  })
  return instance
}

export let db = attachDbLifecycleHandlers(new CcppDatabase())

/** Switch the live IndexedDB binding to an isolated database for the authenticated user. */
export function setActiveUserScope(userId: AuthUserId | null): void {
  if (activeUserId === userId) return
  try {
    db.close()
  } catch {
    // ignore close errors when switching scopes
  }
  activeUserId = userId
  db = attachDbLifecycleHandlers(new CcppDatabase(getAppScope()))
}

export function getChannelName(): string {
  return getAppScope() + ':sync'
}
