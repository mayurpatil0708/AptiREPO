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

export interface MetaControlRow {
  key: 'control'
  openId: string | null
  catalogVersion: string | null
  generation: number
  queueBackfilled?: boolean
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

export function getAppScope(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
  const basePath = new URL(base, document.baseURI).pathname
  return 'ccpp:' + encodeURIComponent(basePath)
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

export const db = new CcppDatabase()

export function getChannelName(): string {
  return getAppScope() + ':sync'
}
