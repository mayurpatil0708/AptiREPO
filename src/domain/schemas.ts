import { z } from 'zod'

export const SectionSchema = z.enum(['Quantitative Aptitude', 'Reasoning Aptitude'])
export const DifficultySchema = z.enum(['easy', 'medium', 'hard'])
export const OptionSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
export const ModeSchema = z.enum(['practice', 'revision', 'mock', 'custom'])
export const ConfidenceSchema = z.enum(['low', 'medium', 'high'])
export const FlagSchema = z.enum([
  'Fast & Right',
  'Slow & Right',
  'Fast & Wrong/Guess',
  'Slow & Wrong',
])

export function isValidLocalDate(day: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) return false
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(0)
  dt.setUTCFullYear(y, m - 1, d)
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

const NonEmptyStr = z.string().refine(s => s.trim().length > 0, 'Must be non-empty')
const Hex64 = z.string().regex(/^[0-9a-f]{64}$/)
const SafeMs = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)

export const QuestionSchema = z.object({
  id: NonEmptyStr,
  section: SectionSchema,
  topic: NonEmptyStr,
  difficulty: DifficultySchema,
  subtopic: NonEmptyStr,
  question: NonEmptyStr,
  options: z.tuple([NonEmptyStr, NonEmptyStr, NonEmptyStr, NonEmptyStr]),
  answer: NonEmptyStr,
  answerIndex: OptionSchema,
  explanation: NonEmptyStr,
}).strict().refine(q => q.options[q.answerIndex] === q.answer, {
  message: 'answer must equal options[answerIndex]',
})

export const QuestionRefSchema = z.object({
  id: NonEmptyStr,
  topicKey: z.string().regex(/^[qr]-[0-9a-f]{16}$/),
  difficulty: DifficultySchema,
  sha256: Hex64,
}).strict()

export const SnapshotSchema = z.object({
  ref: QuestionRefSchema,
  row: QuestionSchema,
}).strict().refine(s => s.ref.id === s.row.id && s.ref.difficulty === s.row.difficulty, {
  message: 'Snapshot ref must match row id and difficulty',
})

export const PoolSchema = z.object({
  topicKey: z.string().regex(/^[qr]-[0-9a-f]{16}$/),
  difficulty: DifficultySchema,
  subtopics: z.array(NonEmptyStr),
  count: z.number().int().min(0).max(100),
}).strict()

export const ItemStateSchema = z.object({
  ref: QuestionRefSchema,
  visited: z.boolean(),
  marked: z.boolean(),
  choice: OptionSchema.nullable(),
  confidence: ConfidenceSchema.nullable(),
  checkedAt: SafeMs.nullable(),
  activeMs: z.number().int().min(0).max(86_400_000 * 30),
  targetMs: z.number().int().positive().max(86_400_000),
}).strict()

export const TestSessionSchema = z.object({
  id: NonEmptyStr,
  version: Hex64,
  revision: z.number().int().min(0),
  mode: ModeSchema,
  label: NonEmptyStr,
  status: z.enum(['active', 'paused', 'submitted']),
  pools: z.array(PoolSchema),
  shuffled: z.boolean(),
  items: z.array(ItemStateSchema).min(1).max(200),
  cursor: z.number().int().min(0),
  createdAt: SafeMs,
  startedAt: SafeMs,
  deadlineAt: SafeMs.nullable(),
  lastSavedAt: SafeMs,
  submittedAt: SafeMs.nullable(),
  finish: z.enum(['manual', 'timeout']).nullable(),
  hiddenCount: z.number().int().min(0),
  penaltyHundredths: z.number().int().min(0).max(100),
  alertsFired: z.array(z.number().int().min(0)),
}).strict().refine(s => s.cursor < s.items.length, {
  message: 'cursor out of bounds',
})

export const AttemptRecordSchema = z.object({
  sessionId: NonEmptyStr,
  ordinal: z.number().int().min(0).max(199),
  mode: ModeSchema,
  ref: QuestionRefSchema,
  subtopic: NonEmptyStr,
  choice: OptionSchema.nullable(),
  correct: z.boolean().nullable(),
  confidence: ConfidenceSchema.nullable(),
  activeMs: z.number().int().min(0),
  targetMs: z.number().int().positive(),
  flag: FlagSchema.nullable(),
  marksHundredths: z.number().int().min(-100).max(100),
  gradedAt: SafeMs,
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isValidLocalDate, 'Invalid calendar date'),
}).strict()

export const BookmarkSchema = z.object({
  ref: QuestionRefSchema,
  createdAt: SafeMs,
}).strict()

export const NoteSchema = z.object({
  ref: QuestionRefSchema,
  text: z.string().max(4000),
  flagged: z.boolean(),
  updatedAt: SafeMs,
}).strict()

export const WrongQueueItemSchema = z.object({
  ref: QuestionRefSchema,
  streak: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  dueAt: SafeMs,
  lastMissAt: SafeMs,
  lastChangeAt: SafeMs,
}).strict()

export const UserSettingsSchema = z.object({
  id: z.literal('settings'),
  theme: z.enum(['system', 'light', 'dark', 'contrast']),
  fontPercent: z.union([z.literal(100), z.literal(112), z.literal(125), z.literal(150)]),
  dailyGoal: z.number().int().min(1).max(200),
  targetsSec: z.object({
    easy: z.number().int().min(5).max(600),
    medium: z.number().int().min(5).max(600),
    hard: z.number().int().min(5).max(600),
  }).strict(),
  timerAlerts: z.boolean(),
  shortcuts: z.boolean(),
  reduceMotion: z.boolean(),
}).strict()

export const BackupV1Schema = z.object({
  schema: z.literal(1),
  version: Hex64,
  exportedAt: SafeMs,
  settings: UserSettingsSchema,
  sessions: z.array(TestSessionSchema),
  attempts: z.array(AttemptRecordSchema),
  bookmarks: z.array(BookmarkSchema),
  notes: z.array(NoteSchema),
  queue: z.array(WrongQueueItemSchema),
  snapshots: z.array(SnapshotSchema),
}).strict()
