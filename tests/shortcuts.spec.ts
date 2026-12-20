import { describe, expect, it, vi } from 'vitest'
import { dispatchShortcutEvent, type ShortcutHandlers } from '../src/hooks/useShortcuts.ts'
import { db } from '../src/store/db.ts'
import { getSettings, saveSettings } from '../src/store/preferences.ts'
import { resetAllProgress } from '../src/store/backup.ts'

function mkEvent(
  key: string,
  overrides: Partial<{
    shiftKey: boolean
    ctrlKey: boolean
    metaKey: boolean
    altKey: boolean
    repeat: boolean
    isComposing: boolean
    defaultPrevented: boolean
    target: EventTarget | null
  }> = {},
) {
  return {
    key,
    shiftKey: overrides.shiftKey ?? false,
    ctrlKey: overrides.ctrlKey ?? false,
    metaKey: overrides.metaKey ?? false,
    altKey: overrides.altKey ?? false,
    repeat: overrides.repeat ?? false,
    isComposing: overrides.isComposing ?? false,
    defaultPrevented: overrides.defaultPrevented ?? false,
    target: overrides.target ?? null,
    preventDefault: vi.fn(),
  }
}

function mkHandlers(overrides: Partial<ShortcutHandlers> = {}): ShortcutHandlers {
  return {
    enabled: true,
    isEditable: true,
    allowBookmark: true,
    allowExplanation: true,
    onSelectOption: vi.fn(),
    onNext: vi.fn(),
    onPrev: vi.fn(),
    onToggleBookmark: vi.fn(),
    onToggleExplanation: vi.fn(),
    onEscape: vi.fn(),
    ...overrides,
  }
}

describe('keyboard shortcut dispatcher (useShortcuts.ts)', () => {
  it('handles lowercase, uppercase, and Shift+N / Shift+P navigation', () => {
    const h = mkHandlers()
    for (const ev of [mkEvent('n'), mkEvent('N'), mkEvent('N', { shiftKey: true })]) {
      expect(dispatchShortcutEvent(ev, h)).toBe(true)
      expect(ev.preventDefault).toHaveBeenCalled()
    }
    expect(h.onNext).toHaveBeenCalledTimes(3)

    for (const ev of [mkEvent('p'), mkEvent('P'), mkEvent('P', { shiftKey: true })]) {
      expect(dispatchShortcutEvent(ev, h)).toBe(true)
      expect(ev.preventDefault).toHaveBeenCalled()
    }
    expect(h.onPrev).toHaveBeenCalledTimes(3)
  })

  it('handles 1-4 and A-D option selection, Shift+B bookmark, and plain B behavior', () => {
    const edit = mkHandlers({ isEditable: true })
    for (const [k, idx] of [
      ['1', 0], ['2', 1], ['3', 2], ['4', 3],
      ['a', 0], ['b', 1], ['C', 2], ['D', 3],
    ] as const) {
      expect(dispatchShortcutEvent(mkEvent(k), edit)).toBe(true)
      expect(edit.onSelectOption).toHaveBeenLastCalledWith(idx)
    }
    // Shift+B always bookmarks even when editable
    expect(dispatchShortcutEvent(mkEvent('B', { shiftKey: true }), edit)).toBe(true)
    expect(edit.onToggleBookmark).toHaveBeenCalledTimes(1)

    // When locked (!isEditable), plain b bookmarks and does NOT select option
    const locked = mkHandlers({ isEditable: false })
    expect(dispatchShortcutEvent(mkEvent('b'), locked)).toBe(true)
    expect(locked.onToggleBookmark).toHaveBeenCalledTimes(1)
    expect(locked.onSelectOption).not.toHaveBeenCalled()
  })

  it('ignores Ctrl/Cmd/Alt combos, repeat, composing, defaultPrevented, modals, and typing fields', () => {
    const h = mkHandlers()
    const input = document.createElement('input')
    input.type = 'text'
    const textarea = document.createElement('textarea')
    const select = document.createElement('select')

    for (const ev of [
      mkEvent('n', { ctrlKey: true }),
      mkEvent('p', { ctrlKey: true }),
      mkEvent('k', { metaKey: true }),
      mkEvent('n', { altKey: true }),
      mkEvent('n', { repeat: true }),
      mkEvent('n', { isComposing: true }),
      mkEvent('n', { defaultPrevented: true }),
      mkEvent('n', { target: input }),
      mkEvent('p', { target: textarea }),
      mkEvent('1', { target: select }),
    ]) {
      expect(dispatchShortcutEvent(ev, h)).toBe(false)
    }
    expect(dispatchShortcutEvent(mkEvent('n'), h, true)).toBe(false)
    expect(h.onNext).not.toHaveBeenCalled()
    expect(h.onPrev).not.toHaveBeenCalled()
    expect(h.onSelectOption).not.toHaveBeenCalled()

    // Escape still runs even when modal is open or shortcuts disabled
    const disabled = mkHandlers({ enabled: false })
    expect(dispatchShortcutEvent(mkEvent('Escape'), disabled, true)).toBe(true)
    expect(disabled.onEscape).toHaveBeenCalledTimes(1)
  })

  it('resolves missing settings row to shortcuts: true and respects explicitly saved false', async () => {
    await resetAllProgress()
    await db.settings.clear()
    expect(await db.settings.get('settings')).toBeUndefined()
    expect((await getSettings()).shortcuts).toBe(true)

    await saveSettings({ shortcuts: false })
    expect((await getSettings()).shortcuts).toBe(false)
  })
})
