import { useEffect, useRef } from 'react'

export interface ShortcutHandlers {
  enabled: boolean
  isEditable: boolean
  allowBookmark: boolean
  allowExplanation: boolean
  onSelectOption?: (idx: 0 | 1 | 2 | 3) => void
  onNext?: () => void
  onPrev?: () => void
  onToggleBookmark?: () => void
  onToggleExplanation?: () => void
  onEscape?: () => void
}

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  const tag = el.tagName
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return type !== 'radio' && type !== 'checkbox'
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (el.isContentEditable) return true
  return false
}

function hasOpenModalDialog(): boolean {
  if (typeof document === 'undefined') return false
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))
}

/**
 * Pure dispatcher exported for unit testing.
 * Handles lowercase, uppercase, Caps Lock, and Shift+N / Shift+P.
 * Preserves Shift+B for bookmarking anytime and plain B for option B when editable.
 * Never hijacks Ctrl/Cmd/Alt browser shortcuts (Ctrl+P, Ctrl+N, Ctrl/Cmd+K, etc.).
 */
export function dispatchShortcutEvent(
  e: Pick<
    KeyboardEvent,
    | 'key'
    | 'defaultPrevented'
    | 'repeat'
    | 'isComposing'
    | 'ctrlKey'
    | 'metaKey'
    | 'altKey'
    | 'shiftKey'
    | 'target'
    | 'preventDefault'
  >,
  h: ShortcutHandlers,
  modalOpen: boolean = false,
): boolean {
  if (e.defaultPrevented) return false

  if (e.key === 'Escape') {
    if (e.isComposing || e.repeat) return false
    if (h.onEscape) {
      h.onEscape()
      return true
    }
    return false
  }

  if (!h.enabled || e.repeat || e.isComposing || modalOpen) return false
  if (isTypingTarget(e.target)) return false
  if (e.ctrlKey || e.metaKey || e.altKey) return false

  const lower = e.key.toLowerCase()

  // Bookmark shortcut: Shift+B works anytime (even while options are editable)
  if (e.shiftKey && lower === 'b') {
    if (h.allowBookmark && h.onToggleBookmark) {
      e.preventDefault()
      h.onToggleBookmark()
      return true
    }
    return false
  }

  // Navigation shortcuts: accept n/N/Shift+N and p/P/Shift+P (Caps Lock safe)
  if (lower === 'n') {
    if (h.onNext) {
      e.preventDefault()
      h.onNext()
      return true
    }
    return false
  }
  if (lower === 'p') {
    if (h.onPrev) {
      e.preventDefault()
      h.onPrev()
      return true
    }
    return false
  }

  // Explanation toggle: e/E/Shift+E when permitted
  if (lower === 'e') {
    if (h.allowExplanation && h.onToggleExplanation) {
      e.preventDefault()
      h.onToggleExplanation()
      return true
    }
    return false
  }

  // Unshifted option selection (1-4 or a-d / A-D with Caps Lock)
  if (!e.shiftKey && h.isEditable && h.onSelectOption) {
    if (lower === '1' || lower === 'a') {
      e.preventDefault()
      h.onSelectOption(0)
      return true
    }
    if (lower === '2' || lower === 'b') {
      e.preventDefault()
      h.onSelectOption(1)
      return true
    }
    if (lower === '3' || lower === 'c') {
      e.preventDefault()
      h.onSelectOption(2)
      return true
    }
    if (lower === '4' || lower === 'd') {
      e.preventDefault()
      h.onSelectOption(3)
      return true
    }
  }

  // Plain B toggles bookmark only when options are NOT editable (e.g., locked practice / review)
  if (!e.shiftKey && lower === 'b' && !h.isEditable && h.allowBookmark && h.onToggleBookmark) {
    e.preventDefault()
    h.onToggleBookmark()
    return true
  }

  return false
}

export function useShortcuts(handlers: ShortcutHandlers): void {
  const ref = useRef(handlers)
  ref.current = handlers

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      dispatchShortcutEvent(e, ref.current, hasOpenModalDialog())
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
