import type { MistakeCategory, MistakeTag, StudentProfile } from '../domain/extended.ts'
import { db } from './db.ts'
import { broadcastSync } from './preferences.ts'

export const DEFAULT_PROFILE: StudentProfile = {
  id: 'profile',
  name: '',
  goal: 'cdac-campus',
  examDate: null,
  preferredDifficulty: 'easy',
  weeklyGoal: 100,
  onboardingCompleted: false,
  sidebarCollapsed: false,
  lastBackupAt: null,
  updatedAt: 0,
}

export async function getProfile(): Promise<StudentProfile> {
  const row = await db.profile.get('profile')
  return row ?? DEFAULT_PROFILE
}

export async function saveProfile(
  patch: Partial<Omit<StudentProfile, 'id'>>,
): Promise<StudentProfile> {
  const next = await db.transaction('rw', db.profile, async () => {
    const current = (await db.profile.get('profile')) ?? DEFAULT_PROFILE
    const weeklyGoal =
      patch.weeklyGoal !== undefined
        ? Number.isFinite(patch.weeklyGoal)
          ? Math.max(5, Math.min(1000, Math.floor(patch.weeklyGoal)))
          : current.weeklyGoal
        : current.weeklyGoal
    const updated: StudentProfile = {
      ...current,
      ...patch,
      id: 'profile',
      name: patch.name !== undefined ? patch.name.trim().slice(0, 48) : current.name,
      weeklyGoal,
      updatedAt: Date.now(),
    }
    await db.profile.put(updated)
    return updated
  })
  broadcastSync('profile')
  return next
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'ST'
  if (parts.length === 1) return Array.from(parts[0]!).slice(0, 2).join('').toUpperCase()
  const first = Array.from(parts[0]!)[0] ?? ''
  const last = Array.from(parts[parts.length - 1]!)[0] ?? ''
  return (first + last).toUpperCase() || 'ST'
}

export async function saveMistakeTag(questionId: string, category: MistakeCategory): Promise<MistakeTag> {
  const row: MistakeTag = {
    questionId,
    category,
    updatedAt: Date.now(),
  }
  await db.mistakeTags.put(row)
  broadcastSync('mistake-tag')
  return row
}

export async function removeMistakeTag(questionId: string): Promise<void> {
  await db.mistakeTags.delete(questionId)
  broadcastSync('mistake-tag')
}
