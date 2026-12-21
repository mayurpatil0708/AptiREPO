import type { UserSettings } from '../domain/models.ts'
import { db, getAppScope, getBasePath, getChannelName } from './db.ts'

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

export interface SyncEvent {
  reason: string
  at: number
}

let themeSwitchGeneration = 0

export function getPrefsMirrorKey(): string {
  return getAppScope() + ':prefs'
}

export function getLastPrefsMirrorKey(): string {
  return 'ccpp:' + encodeURIComponent(getBasePath()) + ':lastPrefs'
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
    const gen = ++themeSwitchGeneration
    void root.offsetHeight
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        if (gen !== themeSwitchGeneration) return
        window.requestAnimationFrame(() => {
          if (gen !== themeSwitchGeneration) return
          root.classList.remove('theme-switching')
        })
      })
    } else {
      root.classList.remove('theme-switching')
    }
  }
}

export function writePrefsMirror(settings: Pick<UserSettings, 'theme' | 'fontPercent' | 'reduceMotion'>): void {
  try {
    const payload = JSON.stringify({
      v: 1,
      theme: settings.theme,
      fontPercent: settings.fontPercent,
      reduceMotion: settings.reduceMotion,
    })
    localStorage.setItem(getPrefsMirrorKey(), payload)
    localStorage.setItem(getLastPrefsMirrorKey(), payload)
  } catch {
    // Ignore storage-blocked environments
  }
}

export function clearPrefsMirror(): void {
  try {
    localStorage.removeItem(getPrefsMirrorKey())
    localStorage.removeItem(getLastPrefsMirrorKey())
  } catch {
    // ignore
  }
}

export async function getSettings(): Promise<UserSettings> {
  const row = await db.settings.get('settings')
  return row ?? DEFAULT_SETTINGS
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.round(value)))
}

export async function saveSettings(patch: Partial<Omit<UserSettings, 'id'>>): Promise<UserSettings> {
  const next = await db.transaction('rw', db.settings, async () => {
    const current = (await db.settings.get('settings')) ?? DEFAULT_SETTINGS
    const mergedTargets = patch.targetsSec
      ? { ...current.targetsSec, ...patch.targetsSec }
      : current.targetsSec
    const updated: UserSettings = {
      ...current,
      ...patch,
      id: 'settings',
      dailyGoal:
        patch.dailyGoal !== undefined
          ? clampInt(patch.dailyGoal, 1, 200, current.dailyGoal)
          : clampInt(current.dailyGoal, 1, 200, DEFAULT_SETTINGS.dailyGoal),
      targetsSec: {
        easy: clampInt(mergedTargets.easy, 5, 600, DEFAULT_SETTINGS.targetsSec.easy),
        medium: clampInt(mergedTargets.medium, 5, 600, DEFAULT_SETTINGS.targetsSec.medium),
        hard: clampInt(mergedTargets.hard, 5, 600, DEFAULT_SETTINGS.targetsSec.hard),
      },
    }
    await db.settings.put(updated)
    return updated
  })
  applyPreferencesToDOM(next)
  writePrefsMirror(next)
  broadcastSync('settings')
  return next
}

export function broadcastSync(reason: string): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(getChannelName())
      ch.postMessage({ reason, at: Date.now() } satisfies SyncEvent)
      ch.close()
    }
  } catch {
    // Ignore BroadcastChannel errors
  }
}

export function subscribeSync(listener: (ev: SyncEvent) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {}
  let ch: BroadcastChannel | null = null
  try {
    ch = new BroadcastChannel(getChannelName())
    const onMessage = (event: MessageEvent<unknown>) => {
      const data = event.data
      if (
        typeof data === 'object' &&
        data !== null &&
        'reason' in data &&
        typeof (data as { reason: unknown }).reason === 'string'
      ) {
        const atRaw = (data as { at?: unknown }).at
        listener({
          reason: (data as { reason: string }).reason,
          at: typeof atRaw === 'number' && Number.isFinite(atRaw) ? atRaw : Date.now(),
        })
      }
    }
    ch.addEventListener('message', onMessage)
    return () => {
      if (!ch) return
      try {
        ch.removeEventListener('message', onMessage)
        ch.close()
      } catch {
        // Ignore close errors
      }
      ch = null
    }
  } catch {
    try {
      ch?.close()
    } catch {
      // Ignore close errors
    }
    return () => {}
  }
}
