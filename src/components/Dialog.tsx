import React, { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], audio[controls], video[controls], summary, [tabindex]:not([tabindex="-1"])'

let scrollLockCount = 0
let savedBodyOverflow = ''

export function acquireBodyScrollLock(): () => void {
  if (typeof document === 'undefined') return () => {}
  if (scrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  scrollLockCount++
  let released = false
  return () => {
    if (released) return
    released = true
    scrollLockCount = Math.max(0, scrollLockCount - 1)
    if (scrollLockCount === 0) {
      document.body.style.overflow = savedBodyOverflow
    }
  }
}

export function getVisibleFocusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(el => {
    if (el.hasAttribute('hidden') || el.closest('[hidden], [inert]')) return false
    if (el.getAttribute('aria-hidden') === 'true') return false
    if (el instanceof HTMLInputElement && el.type === 'hidden') return false
    if ('disabled' in el && Boolean((el as HTMLButtonElement).disabled)) return false
    if (el.style.display === 'none' || el.style.visibility === 'hidden') return false
    return true
  })
}

export interface DialogProps {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
  wide?: boolean
}

export function Dialog({ open, title, description, onClose, children, footer, wide }: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    if (!open) return
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const releaseScroll = acquireBodyScrollLock()
    const panel = panelRef.current

    if (panel) {
      const autofocusEl = panel.querySelector<HTMLElement>('[data-autofocus]')
      if (autofocusEl && getVisibleFocusables(panel).includes(autofocusEl)) {
        autofocusEl.focus()
      } else {
        panel.focus()
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.isComposing || e.defaultPrevented) return
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key === 'Tab' && panel) {
        const focusables = getVisibleFocusables(panel)
        if (focusables.length === 0) {
          e.preventDefault()
          panel.focus()
          return
        }
        const first = focusables[0]!
        const last = focusables[focusables.length - 1]!
        const active = document.activeElement
        if (active === panel || !panel.contains(active)) {
          e.preventDefault()
          ;(e.shiftKey ? last : first).focus()
        } else if (e.shiftKey && active === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && active === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      releaseScroll()
      if (triggerRef.current?.isConnected) {
        triggerRef.current.focus?.()
      }
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onCloseRef.current()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={`dialog-pop surface-card w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} max-h-[90dvh] flex flex-col overflow-hidden shadow-[var(--shadow-md)]`}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--line)]">
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-[var(--ink)]">{title}</h2>
            {description && <p id={descId} className="text-sm text-[var(--muted)] mt-0.5">{description}</p>}
          </div>
          <button
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Close dialog"
            className="btn-touch min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-alt)] text-[var(--muted)] cursor-pointer shrink-0"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="px-5 py-4 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-5 py-3 border-t border-[var(--line)] bg-[var(--surface-alt)]/50 flex flex-wrap items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
