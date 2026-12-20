import type { UserSettings } from '../domain/models.ts'
import { db, getAppScope, getChannelName } from './db.ts'

export const DEFAULT_SETTINGS: UserSettings = {
  id: 'settings',
  theme: 'system',
  fontPercent: 100,
  dailyGoal: 20,
  targetsSec: { easy: 45, medium: 60, hard: 90 },
  timerAlerts: true,
  shortcuts: true,
  reduceMotion: false,
}

export function getPrefsMirrorKey(): string {
  return getAppScope() + ':prefs'
}

export function resolveTheme(theme: UserSettings['theme']): 'light' | 'dark' | 'contrast' {
  if (theme !== 'system') return theme
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

export function applyPreferencesToDOM(settings: Pick<UserSettings, 'theme' | 'fontPercent' | 'reduceMotion'>): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const nextTheme = resolveTheme(settings.theme)
  const themeChanged = root.getAttribute('data-theme') !== nextTheme
  if (themeChanged) {
    root.classList.add('theme-switching')
  }
  root.setAttribute('data-theme', nextTheme)
  root.setAttribute('data-theme-pref', settings.theme)
  root.style.fontSize = `${settings.fontPercent}%`
  if (settings.reduceMotion) {
    root.setAttribute('data-reduce-motion', 'true')
  } else {
    root.removeAttribute('data-reduce-motion')
  }
  if (themeChanged) {
    void root.offsetHeight
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => root.classList.remove('theme-switching'))
      })
    } else {
      root.classList.remove('theme-switching')
    }
  }
}

export function writePrefsMirror(settings: Pick<UserSettings, 'theme' | 'fontPercent' | 'reduceMotion'>): void {
  try {
    localStorage.setItem(
      getPrefsMirrorKey(),
      JSON.stringify({
        v: 1,
        theme: settings.theme,
        fontPercent: settings.fontPercent,
        reduceMotion: settings.reduceMotion,
      }),
    )
  } catch {
    // Ignore storage-blocked environments
  }
}

export function clearPrefsMirror(): void {
  try {
    localStorage.removeItem(getPrefsMirrorKey())
  } catch {
    // ignore
  }
}

export async function getSettings(): Promise<UserSettings> {
  const row = await db.settings.get('settings')
  return row ?? DEFAULT_SETTINGS
}

export async function saveSettings(patch: Partial<Omit<UserSettings, 'id'>>): Promise<UserSettings> {
  const current = await getSettings()
  const next: UserSettings = {
    ...current,
    ...patch,
    id: 'settings',
    targetsSec: patch.targetsSec ? { ...current.targetsSec, ...patch.targetsSec } : current.targetsSec,
  }
  await db.settings.put(next)
  applyPreferencesToDOM(next)
  writePrefsMirror(next)
  broadcastSync('settings')
  return next
}

export function broadcastSync(reason: string): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(getChannelName())
      ch.postMessage({ reason, at: Date.now() })
      ch.close()
    }
  } catch {
    // Ignore BroadcastChannel errors
  }
}
