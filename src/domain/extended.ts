import type { BackupV1, Difficulty, EpochMs } from './models.ts'

export type MistakeCategory =
  | 'conceptual'
  | 'calculation'
  | 'misread'
  | 'time-pressure'
  | 'guessing'

export const MISTAKE_META: Record<
  MistakeCategory,
  { label: string; short: string; description: string; colorVar: string; bgVar: string }
> = {
  conceptual: {
    label: 'Conceptual mistake',
    short: 'Concept',
    description: 'Formula, theorem, or rule needed revision',
    colorVar: 'var(--danger)',
    bgVar: 'var(--danger-bg)',
  },
  calculation: {
    label: 'Calculation mistake',
    short: 'Calculation',
    description: 'Arithmetic, sign, or unit conversion slip',
    colorVar: 'var(--warning)',
    bgVar: 'var(--warning-bg)',
  },
  misread: {
    label: 'Misread question',
    short: 'Misread',
    description: 'Missed a constraint, keyword, or what was asked',
    colorVar: 'var(--review)',
    bgVar: 'var(--review-bg)',
  },
  'time-pressure': {
    label: 'Time pressure',
    short: 'Time',
    description: 'Rushed or ran out of time while solving',
    colorVar: 'var(--action)',
    bgVar: 'var(--action-soft)',
  },
  guessing: {
    label: 'Guessing',
    short: 'Guess',
    description: 'Selected an option without a complete solution',
    colorVar: 'var(--muted)',
    bgVar: 'var(--surface-alt)',
  },
}

export const MISTAKE_CATEGORIES: readonly MistakeCategory[] = [
  'conceptual',
  'calculation',
  'misread',
  'time-pressure',
  'guessing',
]

export interface MistakeTag {
  questionId: string
  category: MistakeCategory
  updatedAt: EpochMs
}

export type PrepGoal =
  | 'cdac-campus'
  | 'service-it'
  | 'product-roles'
  | 'speed-accuracy'

export const PREP_GOAL_LABELS: Record<PrepGoal, string> = {
  'cdac-campus': 'CDAC Campus Placement',
  'service-it': 'IT Services (TCS / Infosys / Capgemini)',
  'product-roles': 'Product & Core Tech Roles',
  'speed-accuracy': 'Speed & Accuracy Mastery',
}

export interface StudentProfile {
  id: 'profile'
  name: string
  goal: PrepGoal
  examDate: string | null // YYYY-MM-DD local date
  preferredDifficulty: Difficulty
  weeklyGoal: number
  onboardingCompleted: boolean
  sidebarCollapsed: boolean
  lastBackupAt: EpochMs | null
  updatedAt: EpochMs
}

export type DailyPlanKind = 'revision' | 'weak-topic' | 'new-topic' | 'timed-optional'

export interface PersistedPlanSlot {
  id: string
  kind: Exclude<DailyPlanKind, 'timed-optional'>
  topicKey?: string
  difficulty?: Difficulty
  reason: string
  targetCount: number
  createdAt: EpochMs
}

export interface StoredDailyPlan {
  day: string // YYYY-MM-DD local day
  catalogVersion: string
  goalAtFreeze: number
  slots: PersistedPlanSlot[]
  updatedAt: EpochMs
}

export interface BackupV2 extends Omit<BackupV1, 'schema'> {
  schema: 2
  profile?: StudentProfile
  mistakeTags?: MistakeTag[]
}

export interface SavedTestPreset {
  id: string
  name: string
  quantKeys: string[]
  reasonKeys: string[]
  quantCount: number
  reasonCount: number
  levels: Difficulty[]
  durationMinutes: number
  penaltyText: string
  shuffle: boolean
  preferUnattempted: boolean
  createdAt: EpochMs
  updatedAt: EpochMs
}

export interface BackupV3 extends Omit<BackupV1, 'schema'> {
  schema: 3
  profile?: StudentProfile
  mistakeTags?: MistakeTag[]
  dailyPlans?: StoredDailyPlan[]
}

export interface BackupV4 extends Omit<BackupV1, 'schema'> {
  schema: 4
  profile?: StudentProfile
  mistakeTags?: MistakeTag[]
  dailyPlans?: StoredDailyPlan[]
  customPresets?: SavedTestPreset[]
}
