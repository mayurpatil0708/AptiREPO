export function localDay(ms: number = Date.now()): string {
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function addDaysLocal(dayStr: string, delta: number): string {
  const [y, m, d] = dayStr.split('-').map(Number)
  const dt = new Date(y!, (m! - 1), d!, 12, 0, 0)
  dt.setDate(dt.getDate() + delta)
  return localDay(dt.getTime())
}

export function formatShortDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function formatDateTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000))
  if (totalSec < 60) return `${totalSec} s`
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return s === 0 ? `${m}m` : `${m}m ${s}s`
}

export function formatDueLabel(dueAt: number, now: number = Date.now()): string {
  if (now >= dueAt) return 'Due now'
  const diffMs = dueAt - now
  const mins = Math.ceil(diffMs / 60_000)
  if (mins < 60) return `Due in ${mins} min`
  const hours = Math.ceil(diffMs / 3_600_000)
  if (hours < 24) return `Due in ${hours} hr`
  const days = Math.ceil(diffMs / 86_400_000)
  return days === 1 ? 'Due tomorrow' : `Due in ${days} days`
}

/** 12 weeks ending with the current week, Monday-first. */
export function buildHeatmapWeeks(todayStr: string = localDay()): string[][] {
  const [y, m, d] = todayStr.split('-').map(Number)
  const dt = new Date(y!, m! - 1, d!, 12, 0, 0)
  const jsDay = dt.getDay() // 0=Sun..6=Sat
  const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay
  const thisMonday = addDaysLocal(todayStr, mondayOffset)
  const start = addDaysLocal(thisMonday, -11 * 7)
  const weeks: string[][] = []
  for (let w = 0; w < 12; w++) {
    const col: string[] = []
    for (let r = 0; r < 7; r++) {
      col.push(addDaysLocal(start, w * 7 + r))
    }
    weeks.push(col)
  }
  return weeks
}

export function computeStreak(activeDays: Set<string>, todayStr: string = localDay()): number {
  let cursor = activeDays.has(todayStr) ? todayStr : addDaysLocal(todayStr, -1)
  if (!activeDays.has(cursor)) return 0
  let count = 0
  while (activeDays.has(cursor)) {
    count++
    cursor = addDaysLocal(cursor, -1)
  }
  return count
}

export function getGreeting(now: Date = new Date()): string {
  const h = now.getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

export function daysUntilLocalDate(targetDay: string, todayStr: string = localDay()): number {
  const [ty, tm, td] = targetDay.split('-').map(Number)
  const [cy, cm, cd] = todayStr.split('-').map(Number)
  const t = new Date(ty!, tm! - 1, td!, 12, 0, 0).getTime()
  const c = new Date(cy!, cm! - 1, cd!, 12, 0, 0).getTime()
  return Math.round((t - c) / 86_400_000)
}

export function formatRelativeDay(ms: number | null): string {
  if (!ms) return 'Never'
  const days = Math.floor((Date.now() - ms) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 30) return `${days} days ago`
  return formatShortDate(ms)
}
