export type Section = 'Quantitative Aptitude' | 'Reasoning Aptitude'
export type Difficulty = 'easy' | 'medium' | 'hard'
export type Option = 0 | 1 | 2 | 3
export type Mode = 'practice' | 'revision' | 'mock' | 'custom'
export type Confidence = 'low' | 'medium' | 'high'
export type EpochMs = number
export type Flag = 'Fast & Right' | 'Slow & Right' | 'Fast & Wrong/Guess' | 'Slow & Wrong'

export interface Question {
  id: string
  section: Section
  topic: string
  difficulty: Difficulty
  subtopic: string
  question: string
  options: [string, string, string, string]
  answer: string
  answerIndex: Option
  explanation: string
}

export interface FileEntry {
  difficulty: Difficulty
  sha256: string
  bytes: number
  count: number
  subtopics: [string, number][]  // exact label and count, no splitting
}
export interface TopicEntry {
  key: string
  section: Section
  folder: string
  topic: string
  files: FileEntry[]
}
export interface Manifest {
  schema: 1
  version: string
  bytes: number
  total: number
  topics: TopicEntry[]
}
export interface QuestionRef {
  id: string
  topicKey: string
  difficulty: Difficulty
  sha256: string                // source file digest
}
export interface Snapshot {
  ref: QuestionRef
  row: Question
}
export interface Pool {
  topicKey: string
  difficulty: Difficulty
  subtopics: string[]           // [] means any
  count: number                 // resolved quota
}
export interface ItemState {
  ref: QuestionRef
  visited: boolean
  marked: boolean
  choice: Option | null
  confidence: Confidence | null
  checkedAt: EpochMs | null     // practice/revision only
  activeMs: number
  targetMs: number
}
export interface TestSession {
  id: string
  version: string               // manifest version pinned at launch
  revision: number              // increments at each committed update
  mode: Mode
  label: string
  status: 'active' | 'paused' | 'submitted'
  pools: Pool[]
  shuffled: boolean
  items: ItemState[]            // final presentation order, never regenerated
  cursor: number                // zero-based
  createdAt: EpochMs
  startedAt: EpochMs
  deadlineAt: EpochMs | null
  lastSavedAt: EpochMs
  submittedAt: EpochMs | null
  finish: 'manual' | 'timeout' | null
  hiddenCount: number
  penaltyHundredths: number     // magnitude, correct always +100
  alertsFired: number[]         // remaining-second thresholds
}
export interface AttemptRecord {
  sessionId: string
  ordinal: number               // zero-based index into items
  mode: Mode
  ref: QuestionRef
  subtopic: string
  choice: Option | null
  correct: boolean | null       // null iff blank
  confidence: Confidence | null
  activeMs: number
  targetMs: number
  flag: Flag | null
  marksHundredths: number
  gradedAt: EpochMs
  day: string                   // local YYYY-MM-DD at grading
}
export interface Bookmark {
  ref: QuestionRef
  createdAt: EpochMs
}
export interface Note {
  ref: QuestionRef
  text: string
  flagged: boolean
  updatedAt: EpochMs
}
export interface WrongQueueItem {
  ref: QuestionRef
  streak: 0 | 1 | 2 | 3
  dueAt: EpochMs
  lastMissAt: EpochMs
  lastChangeAt: EpochMs
}
export interface Band {
  n: number                     // distinct answered
  c: number                     // latest correct
  f: number                     // latest correct and within target
}
export interface TopicProgress {
  topicKey: string
  version: string
  byDifficulty: Record<Difficulty, Band>
  mastery: number
  lastAnsweredAt: EpochMs | null
}
export interface UserSettings {
  id: 'settings'
  theme: 'system' | 'light' | 'dark' | 'contrast'
  fontPercent: 100 | 112 | 125 | 150
  dailyGoal: number
  targetsSec: Record<Difficulty, number>
  timerAlerts: boolean
  shortcuts: boolean
  reduceMotion: boolean
}
export interface BackupV1 {
  schema: 1
  version: string
  exportedAt: EpochMs
  settings: UserSettings
  sessions: TestSession[]
  attempts: AttemptRecord[]
  bookmarks: Bookmark[]
  notes: Note[]
  queue: WrongQueueItem[]
  snapshots: Snapshot[]
}
