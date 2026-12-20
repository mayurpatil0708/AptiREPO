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
  if (tag === 'INPUT' && (el as HTMLInputElement).type !== 'radio' && (el as HTMLInputElement).type !== 'checkbox') {
    return true
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (el.isContentEditable) return true
  return false
}

export function useShortcuts(handlers: ShortcutHandlers): void {
  const ref = useRef(handlers)
  ref.current = handlers

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const h = ref.current
      if (e.key === 'Escape') {
        h.onEscape?.()
        return
      }
      if (!h.enabled || e.repeat || e.isComposing) return
      if (isTypingTarget(e.target)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return

      const key = e.key
      if (e.shiftKey) {
        if ((key === 'B' || key === 'b') && h.allowBookmark) {
          e.preventDefault()
          h.onToggleBookmark?.()
        }
        return
      }

      if (h.isEditable && h.onSelectOption) {
        if (key === '1' || key === 'a' || key === 'A') {
          e.preventDefault()
          h.onSelectOption(0)
          return
        }
        if (key === '2' || key === 'b' || key === 'B') {
          e.preventDefault()
          h.onSelectOption(1)
          return
        }
        if (key === '3' || key === 'c' || key === 'C') {
          e.preventDefault()
          h.onSelectOption(2)
          return
        }
        if (key === '4' || key === 'd' || key === 'D') {
          e.preventDefault()
          h.onSelectOption(3)
          return
        }
      }

      if ((key === 'b' || key === 'B') && !h.isEditable && h.allowBookmark) {
        e.preventDefault()
        h.onToggleBookmark?.()
        return
      }
      if (key === 'n' || key === 'N') {
        e.preventDefault()
        h.onNext?.()
        return
      }
      if (key === 'p' || key === 'P') {
        e.preventDefault()
        h.onPrev?.()
        return
      }
      if ((key === 'e' || key === 'E') && h.allowExplanation) {
        e.preventDefault()
        h.onToggleExplanation?.()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
