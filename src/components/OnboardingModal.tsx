import { useCallback, useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { Difficulty } from '../domain/models.ts'
import { PREP_GOAL_LABELS, type PrepGoal } from '../domain/extended.ts'
import { saveProfile } from '../store/profile.ts'
import { saveSettings } from '../store/preferences.ts'
import { Dialog } from './Dialog.tsx'
import { Button } from './Button.tsx'

function clampDailyGoal(raw: string): number {
  const n = Math.floor(Number(raw))
  if (!Number.isFinite(n) || n < 1) return 20
  return Math.max(1, Math.min(200, n))
}

export function OnboardingModal({
  open,
  onClose,
  onComplete,
}: {
  open: boolean
  onClose: () => void
  onComplete: () => void
}) {
  const [name, setName] = useState('')
  const [dailyGoalText, setDailyGoalText] = useState('20')
  const [goal, setGoal] = useState<PrepGoal>('cdac-campus')
  const [examDate, setExamDate] = useState('')
  const [difficulty, setDifficulty] = useState<Difficulty>('easy')
  const [saving, setSaving] = useState(false)

  const skip = useCallback(async () => {
    await saveProfile({ onboardingCompleted: true })
    onClose()
  }, [onClose])

  const submit = async () => {
    setSaving(true)
    const goalNum = clampDailyGoal(dailyGoalText)
    try {
      await saveSettings({ dailyGoal: goalNum })
      await saveProfile({
        name: name.trim(),
        goal,
        examDate: examDate || null,
        preferredDifficulty: difficulty,
        weeklyGoal: Math.max(10, Math.min(1000, goalNum * 5)),
        onboardingCompleted: true,
      })
      onComplete()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      title="Personalize your study workspace"
      description="Optional — everything is saved privately on this device. You can edit this anytime in Settings."
      onClose={skip}
      footer={
        <>
          <Button variant="ghost" onClick={skip}>Skip for now</Button>
          <Button variant="primary" loading={saving} onClick={submit}>
            <Sparkles size={15} aria-hidden="true" /> Save & get started
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="space-y-1.5">
          <label htmlFor="onb-name" className="block font-semibold text-[var(--ink)]">
            Your name <span className="font-normal text-[var(--muted)]">(optional)</span>
          </label>
          <input
            id="onb-name"
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            maxLength={48}
            placeholder="e.g., Sakshi"
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label htmlFor="onb-goal" className="block font-semibold text-[var(--ink)]">
              Preparation goal
            </label>
            <select
              id="onb-goal"
              value={goal}
              onChange={e => setGoal(e.target.value as PrepGoal)}
              className="w-full min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
            >
              {Object.entries(PREP_GOAL_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="onb-target" className="block font-semibold text-[var(--ink)]">
              Daily question target
            </label>
            <div className="flex items-center gap-2">
              <input
                id="onb-target"
                type="number"
                min={1}
                max={200}
                value={dailyGoalText}
                onChange={e => setDailyGoalText(e.target.value)}
                onBlur={() => setDailyGoalText(String(clampDailyGoal(dailyGoalText)))}
                className="w-24 min-h-[44px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] font-semibold tabular-nums text-[var(--ink)]"
              />
              <span className="text-xs text-[var(--muted)]">questions / day</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label htmlFor="onb-date" className="block font-semibold text-[var(--ink)]">
              Target exam date <span className="font-normal text-[var(--muted)]">(optional)</span>
            </label>
            <input
              id="onb-date"
              type="date"
              value={examDate}
              onChange={e => setExamDate(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
            />
          </div>

          <div className="space-y-1.5">
            <span id="onb-diff-label" className="block font-semibold text-[var(--ink)]">Preferred difficulty</span>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-labelledby="onb-diff-label">
              {(['easy', 'medium', 'hard'] as const).map(lv => (
                <button
                  key={lv}
                  type="button"
                  aria-pressed={difficulty === lv}
                  onClick={() => setDifficulty(lv)}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold capitalize cursor-pointer transition-colors ${
                    difficulty === lv
                      ? 'bg-[var(--action)] text-[var(--on-action)] border-transparent'
                      : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--line)] hover:bg-[var(--surface-alt)]'
                  }`}
                >
                  {lv}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
