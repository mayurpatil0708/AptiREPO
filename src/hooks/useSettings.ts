import { useLiveQuery } from 'dexie-react-hooks'
import type { UserSettings } from '../domain/models.ts'
import { db } from '../store/db.ts'
import { DEFAULT_SETTINGS } from '../store/preferences.ts'

/**
 * Shared live settings reader that ALWAYS resolves to a valid UserSettings object.
 * Unlike passing DEFAULT_SETTINGS as the 3rd arg to useLiveQuery(db.settings.get),
 * this falls back to DEFAULT_SETTINGS when the query completes with no saved row yet
 * (e.g., brand-new accounts), while strictly respecting explicitly saved false values.
 */
export function useSettings(): UserSettings {
  return (
    useLiveQuery(
      async () => (await db.settings.get('settings')) ?? DEFAULT_SETTINGS,
      [],
      DEFAULT_SETTINGS,
    ) ?? DEFAULT_SETTINGS
  )
}
