import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { LogOut } from 'lucide-react'
import { PREP_GOAL_LABELS, type PrepGoal } from '../domain/extended.ts'
import type { Difficulty } from '../domain/models.ts'
import { useAuth } from '../app/auth.tsx'
import { db } from '../store/db.ts'
import { useSettings } from '../hooks/useSettings.ts'
import { DEFAULT_SETTINGS, saveSettings } from '../store/preferences.ts'
import { DEFAULT_PROFILE, getInitials, saveProfile } from '../store/profile.ts'
import { describeStorageError } from '../store/repository.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import { BackupPanel } from '../features/settings/BackupPanel.tsx'
import { useToast } from '../components/Toast.tsx'
import { Banner } from '../components/Status.tsx'
import { Button } from '../components/Button.tsx'
import { formatBytes } from '../utils/format.ts'
import { formatShortDate } from '../utils/dates.ts'

export default function Settings() {
  const { manifest } = useCatalog()
  const { push } = useToast()
  const auth = useAuth()
  const settings = useSettings()
  const profile = useLiveQuery(async () => (await db.profile.get('profile')) ?? null, [])
  const [storageInfo, setStorageInfo] = useState<string>('Checking…')
  const [nameDraft, setNameDraft] = useState('')
  const [nameSynced, setNameSynced] = useState(false)
  const [dailyDraft, setDailyDraft] = useState<string>(String(DEFAULT_SETTINGS.dailyGoal))
  const [weeklyDraft, setWeeklyDraft] = useState<string>(String(DEFAULT_PROFILE.weeklyGoal))
  const [targetDrafts, setTargetDrafts] = useState<Record<'easy' | 'medium' | 'hard', string>>({
    easy: String(DEFAULT_SETTINGS.targetsSec.easy),
    medium: String(DEFAULT_SETTINGS.targetsSec.medium),
    hard: String(DEFAULT_SETTINGS.targetsSec.hard),
  })
  const [goalError, setGoalError] = useState<string | null>(null)
  const [goalErrorField, setGoalErrorField] = useState<string | null>(null)
  const [toggleDrafts, setToggleDrafts] = useState<Partial<Record<'timerAlerts' | 'shortcuts' | 'reduceMotion', boolean>>>({})

  const refreshStorageEstimate = useCallback(() => {
    if (navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then(est => {
          setStorageInfo(`${formatBytes(est.usage ?? 0)} used of ${formatBytes(est.quota ?? 0)} available`)
        })
        .catch(() => setStorageInfo('Unavailable in this browser'))
    } else {
      setStorageInfo('Storage API unavailable')
    }
  }, [])

  useEffect(() => {
    refreshStorageEstimate()
  }, [refreshStorageEstimate])

  const update = async (patch: Parameters<typeof saveSettings>[0]) => {
    try {
      await saveSettings(patch)
      push({ tone: 'success', title: 'Preferences saved' })
    } catch (err) {
      push({ tone: 'danger', title: 'Could not save preferences', description: describeStorageError(err) })
    }
  }

  const updateProfile = async (patch: Parameters<typeof saveProfile>[0]) => {
    try {
      await saveProfile(patch)
      push({ tone: 'success', title: 'Profile updated' })
    } catch (err) {
      push({ tone: 'danger', title: 'Could not update profile', description: describeStorageError(err) })
    }
  }

  const handleToggle = (key: 'timerAlerts' | 'shortcuts' | 'reduceMotion', val: boolean) => {
    setToggleDrafts(prev => ({ ...prev, [key]: val }))
    update({ [key]: val }).finally(() => {
      setToggleDrafts(prev => {
        const next = { ...prev }
        delete next[key]
        return next
      })
    })
  }

  const handleLogout = async () => {
    if (!auth) return
    try {
      await auth.logout()
    } catch (err) {
      push({ tone: 'danger', title: 'Could not sign out', description: describeStorageError(err) })
    }
  }

  useEffect(() => {
    if (profile !== undefined && !nameSynced) {
      setNameDraft(profile?.name ?? '')
      setWeeklyDraft(String((profile ?? DEFAULT_PROFILE).weeklyGoal))
      setNameSynced(true)
    }
  }, [profile, nameSynced])

  useEffect(() => {
    setDailyDraft(String(settings.dailyGoal))
  }, [settings.dailyGoal])

  useEffect(() => {
    setTargetDrafts({
      easy: String(settings.targetsSec.easy),
      medium: String(settings.targetsSec.medium),
      hard: String(settings.targetsSec.hard),
    })
  }, [settings.targetsSec.easy, settings.targetsSec.medium, settings.targetsSec.hard])

  useEffect(() => {
    if (profile) {
      setWeeklyDraft(String(profile.weeklyGoal))
    }
  }, [profile?.weeklyGoal])

  const cur = settings
  const prof = profile ?? DEFAULT_PROFILE
  const backupStale = !prof.lastBackupAt || Date.now() - prof.lastBackupAt > 14 * 86_400_000
  const nameDirty = nameDraft.trim() !== prof.name

  const commitName = () => {
    if (nameDirty) {
      void updateProfile({ name: nameDraft.trim() })
    }
  }

  const commitIntDraft = async (
    fieldId: string,
    raw: string,
    min: number,
    max: number,
    currentVal: number,
    reset: (val: string) => void,
    label: string,
    onValid: (val: number) => Promise<void>,
  ) => {
    const trimmed = raw.trim()
    const num = Math.floor(Number(trimmed))
    if (!trimmed || !Number.isFinite(num) || num < min || num > max) {
      setGoalError(`${label} must be between ${min} and ${max}.`)
      setGoalErrorField(fieldId)
      reset(String(currentVal))
      return
    }
    setGoalError(null)
    setGoalErrorField(null)
    reset(String(num))
    if (num !== currentVal) await onValid(num)
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--ink)] m-0">
          Profile &amp; Settings
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1 m-0">
          Private sign-in protects access; study progress, notes, and backups are stored locally on this device.
        </p>
      </div>

      {/* Student Profile */}
      <section className="surface-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <span
              className="w-14 h-14 rounded-2xl flex items-center justify-center text-lg font-extrabold bg-[var(--action)] text-[var(--on-action)] shrink-0"
              aria-hidden="true"
            >
              {getInitials(nameDraft || prof.name || auth?.user.name || '')}
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[var(--ink)] m-0">Student profile</h2>
              <p className="text-xs text-[var(--muted)] m-0 truncate">
                {auth ? `Signed in as ${auth.user.email} · isolated progress on this device.` : 'Used locally for personalized greetings and study planning.'}
              </p>
            </div>
          </div>
          {auth && (
            <button
              type="button"
              onClick={handleLogout}
              className="btn-touch inline-flex items-center gap-2 px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--danger-bg)] hover:border-[var(--danger)]/40 hover:text-[var(--danger)] text-sm font-semibold text-[var(--ink)] cursor-pointer transition-colors"
            >
              <LogOut size={16} aria-hidden="true" />
              <span>Sign out</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="profile-name" className="block text-sm font-semibold text-[var(--ink)]">Your name</label>
            <div className="flex items-center gap-2">
              <input
                id="profile-name"
                type="text"
                maxLength={48}
                value={nameDraft}
                onChange={e => setNameDraft(e.target.value)}
                onBlur={commitName}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitName()
                    e.currentTarget.blur()
                  }
                }}
                placeholder="e.g., Sakshi"
                className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--ink)]"
              />
              {nameDirty && (
                <Button size="sm" variant="primary" className="min-h-[44px] shrink-0" onClick={commitName}>
                  Save
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-goal" className="block text-sm font-semibold text-[var(--ink)]">Preparation goal</label>
            <select
              id="profile-goal"
              value={prof.goal}
              onChange={e => updateProfile({ goal: e.target.value as PrepGoal })}
              className="w-full min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--ink)]"
            >
              {Object.entries(PREP_GOAL_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-exam-date" className="block text-sm font-semibold text-[var(--ink)]">
              Target exam date <span className="font-normal text-[var(--muted)]">(optional)</span>
            </label>
            <input
              id="profile-exam-date"
              type="date"
              value={prof.examDate ?? ''}
              onChange={e => updateProfile({ examDate: e.target.value || null })}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--ink)]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-diff" className="block text-sm font-semibold text-[var(--ink)]">Preferred difficulty</label>
            <select
              id="profile-diff"
              value={prof.preferredDifficulty}
              onChange={e => updateProfile({ preferredDifficulty: e.target.value as Difficulty })}
              className="w-full min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--ink)]"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
        </div>
      </section>

      {/* Appearance */}
      <section className="surface-card p-5 sm:p-6 space-y-5">
        <h2 className="text-base font-bold text-[var(--ink)] m-0">Appearance</h2>

        <fieldset className="border-0 p-0 m-0 space-y-2.5">
          <legend className="text-sm font-medium text-[var(--muted)] mb-2">Theme</legend>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {([
              ['system', 'System', 'bg-gradient-to-br from-[#f6f7fb] to-[#091021]'],
              ['light', 'Light', 'bg-[#f6f7fb]'],
              ['dark', 'Dark', 'bg-[#091021]'],
              ['contrast', 'High contrast', 'bg-[#000000] ring-2 ring-inset ring-[#ffff00]'],
            ] as const).map(([val, label, swatch]) => (
              <button
                key={val}
                type="button"
                aria-pressed={cur.theme === val}
                onClick={() => update({ theme: val })}
                className={`min-h-[44px] p-3 rounded-xl border text-left cursor-pointer transition-colors flex flex-col gap-2 ${
                  cur.theme === val
                    ? 'border-[var(--action)] ring-2 ring-[var(--action)] bg-[var(--action-soft)]/50'
                    : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--line-strong)]'
                }`}
              >
                <span className={`w-full h-9 rounded-lg border border-[var(--line)] ${swatch}`} aria-hidden="true" />
                <span className="text-xs font-bold text-[var(--ink)]">{label}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="border-0 p-0 m-0 space-y-2">
          <legend className="text-sm font-medium text-[var(--muted)] mb-2">Reading text size</legend>
          <div className="flex flex-wrap gap-2">
            {([100, 112, 125, 150] as const).map(pct => (
              <button
                key={pct}
                type="button"
                aria-pressed={cur.fontPercent === pct}
                onClick={() => update({ fontPercent: pct })}
                className={`btn-touch px-4 rounded-xl border text-sm font-semibold tabular-nums cursor-pointer ${
                  cur.fontPercent === pct
                    ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent'
                    : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--line)] hover:border-[var(--line-strong)]'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
          <p className="text-sm text-[var(--muted)] pt-1 m-0">
            Live sample: ₹1,250 × 12% = ₹150 · √144 = 12 · A → B
          </p>
        </fieldset>
      </section>

      {/* Study Goals & Pace */}
      <section className="surface-card p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold text-[var(--ink)] m-0">Study goals &amp; pacing targets</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="daily-goal" className="block text-sm font-medium text-[var(--ink)]">Daily goal (unique questions)</label>
            <input
              id="daily-goal"
              type="number"
              min={1}
              max={200}
              aria-invalid={goalErrorField === 'daily-goal' || undefined}
              aria-describedby={goalErrorField === 'daily-goal' ? 'goal-error' : undefined}
              value={dailyDraft}
              onChange={e => setDailyDraft(e.target.value)}
              onBlur={() =>
                commitIntDraft('daily-goal', dailyDraft, 1, 200, cur.dailyGoal, setDailyDraft, 'Daily goal', v => update({ dailyGoal: v }))
              }
              onKeyDown={e => {
                if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur()
              }}
              className="w-full sm:w-32 min-h-[44px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-semibold tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="weekly-goal" className="block text-sm font-medium text-[var(--ink)]">Weekly goal (questions)</label>
            <input
              id="weekly-goal"
              type="number"
              min={5}
              max={1000}
              aria-invalid={goalErrorField === 'weekly-goal' || undefined}
              aria-describedby={goalErrorField === 'weekly-goal' ? 'goal-error' : undefined}
              value={weeklyDraft}
              onChange={e => setWeeklyDraft(e.target.value)}
              onBlur={() =>
                commitIntDraft('weekly-goal', weeklyDraft, 5, 1000, prof.weeklyGoal, setWeeklyDraft, 'Weekly goal', v => updateProfile({ weeklyGoal: v }))
              }
              onKeyDown={e => {
                if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur()
              }}
              className="w-full sm:w-32 min-h-[44px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-semibold tabular-nums"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {([
            ['easy', 'Easy target (seconds)'],
            ['medium', 'Medium target (seconds)'],
            ['hard', 'Hard target (seconds)'],
          ] as const).map(([lv, label]) => {
            const fieldId = `target-${lv}`
            return (
              <div key={lv} className="space-y-1">
                <label htmlFor={fieldId} className="block text-xs font-medium text-[var(--muted)]">
                  {label}
                </label>
                <input
                  id={fieldId}
                  type="number"
                  min={5}
                  max={600}
                  aria-invalid={goalErrorField === fieldId || undefined}
                  aria-describedby={goalErrorField === fieldId ? 'goal-error' : undefined}
                  value={targetDrafts[lv]}
                  onChange={e => setTargetDrafts(prev => ({ ...prev, [lv]: e.target.value }))}
                  onBlur={() =>
                    commitIntDraft(
                      fieldId,
                      targetDrafts[lv],
                      5,
                      600,
                      cur.targetsSec[lv],
                      val => setTargetDrafts(prev => ({ ...prev, [lv]: val })),
                      label,
                      v => update({ targetsSec: { ...cur.targetsSec, [lv]: v } }),
                    )
                  }
                  onKeyDown={e => {
                    if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur()
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-semibold tabular-nums"
                />
              </div>
            )
          })}
        </div>
        {goalError && (
          <p id="goal-error" role="alert" className="text-xs font-medium text-[var(--danger)] m-0">
            {goalError}
          </p>
        )}
        <p className="text-xs text-[var(--muted)] m-0">
          Target changes apply only to future sessions so historical speed flags stay accurate.
        </p>
      </section>

      {/* Accessibility & Keyboard Reference */}
      <section className="surface-card p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold text-[var(--ink)] m-0">Accessibility &amp; shortcuts</h2>
        <div className="space-y-1">
          <label className="flex items-center gap-3 min-h-[44px] py-1 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={toggleDrafts.timerAlerts ?? cur.timerAlerts}
              onChange={e => handleToggle('timerAlerts', e.target.checked)}
              className="w-4 h-4 accent-[var(--action)] shrink-0"
            />
            <span>Show 5-minute and 1-minute countdown alerts</span>
          </label>
          <label className="flex items-center gap-3 min-h-[44px] py-1 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={toggleDrafts.shortcuts ?? cur.shortcuts}
              onChange={e => handleToggle('shortcuts', e.target.checked)}
              className="w-4 h-4 accent-[var(--action)] shrink-0"
            />
            <span>Enable keyboard shortcuts while solving</span>
          </label>
          <label className="flex items-center gap-3 min-h-[44px] py-1 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={toggleDrafts.reduceMotion ?? cur.reduceMotion}
              onChange={e => handleToggle('reduceMotion', e.target.checked)}
              className="w-4 h-4 accent-[var(--action)] shrink-0"
            />
            <span>Reduce non-essential motion and animations</span>
          </label>
        </div>

        <div className="pt-3 border-t border-[var(--line)] grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          {[
            ['1–4 / A–D', 'Select option'],
            ['N / P (incl. Shift)', 'Next / Previous'],
            ['Shift + B', 'Bookmark anytime'],
            ['E', 'Toggle explanation'],
          ].map(([k, desc]) => (
            <div key={k} className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[var(--surface-alt)]">
              <kbd className="kbd-pill shrink-0">{k}</kbd>
              <span className="text-[var(--muted)] text-right">{desc}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Backup & Storage */}
      <section className="surface-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--ink)] m-0">Backup &amp; device storage</h2>
          <span className="text-xs text-[var(--muted)] tabular-nums">{storageInfo}</span>
        </div>
        {backupStale && (
          <Banner tone="info">
            {prof.lastBackupAt
              ? `Last backup exported on ${formatShortDate(prof.lastBackupAt)}. Export a fresh copy to keep your profile, notes, mistake tags, daily plan, and saved test presets safe.`
              : 'All progress is saved on this device only. Export a backup periodically to protect your profile, notes, mistake tags, daily plan, saved test presets, and history.'}
          </Banner>
        )}
        <BackupPanel manifest={manifest} onChanged={refreshStorageEstimate} />
      </section>
    </div>
  )
}
