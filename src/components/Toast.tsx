import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Info, Trophy, X } from 'lucide-react'

export type ToastTone = 'info' | 'success' | 'warning' | 'danger' | 'achievement'

export interface ToastItem {
  id: string
  tone: ToastTone
  title: string
  description?: string
}

interface ToastContextValue {
  push: (toast: Omit<ToastItem, 'id'>) => void
}

interface ToastTimer {
  timerId: number | null
  remaining: number
  startedAt: number
}

const ToastContext = createContext<ToastContextValue>({ push: () => {} })

export function useToast() {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const timersRef = useRef<Map<string, ToastTimer>>(new Map())

  const remove = useCallback((id: string) => {
    const entry = timersRef.current.get(id)
    if (entry?.timerId != null) {
      window.clearTimeout(entry.timerId)
    }
    timersRef.current.delete(id)
    setItems(prev => prev.filter(t => t.id !== id))
  }, [])

  const startTimer = useCallback(
    (id: string, duration: number) => {
      const prev = timersRef.current.get(id)
      if (prev?.timerId != null) {
        window.clearTimeout(prev.timerId)
      }
      const timerId = window.setTimeout(() => remove(id), duration)
      timersRef.current.set(id, { timerId, remaining: duration, startedAt: Date.now() })
    },
    [remove],
  )

  const pauseTimer = useCallback((id: string) => {
    const entry = timersRef.current.get(id)
    if (!entry || entry.timerId === null) return
    window.clearTimeout(entry.timerId)
    const elapsed = Math.max(0, Date.now() - entry.startedAt)
    timersRef.current.set(id, {
      timerId: null,
      remaining: Math.max(800, entry.remaining - elapsed),
      startedAt: Date.now(),
    })
  }, [])

  const resumeTimer = useCallback(
    (id: string) => {
      const entry = timersRef.current.get(id)
      if (!entry || entry.timerId !== null) return
      startTimer(id, entry.remaining)
    },
    [startTimer],
  )

  useEffect(() => {
    const map = timersRef.current
    return () => {
      for (const entry of map.values()) {
        if (entry.timerId !== null) window.clearTimeout(entry.timerId)
      }
      map.clear()
    }
  }, [])

  const push = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const duration = toast.tone === 'achievement' ? 5000 : 3200
      setItems(prev => {
        const deduped = prev.filter(old => {
          const same = old.tone === toast.tone && old.title === toast.title && old.description === toast.description
          if (same) {
            const entry = timersRef.current.get(old.id)
            if (entry?.timerId != null) window.clearTimeout(entry.timerId)
            timersRef.current.delete(old.id)
          }
          return !same
        })
        const next = [...deduped, { ...toast, id }]
        if (next.length > 3) {
          const evicted = next.slice(0, next.length - 3)
          for (const old of evicted) {
            const entry = timersRef.current.get(old.id)
            if (entry?.timerId != null) window.clearTimeout(entry.timerId)
            timersRef.current.delete(old.id)
          }
          return next.slice(-3)
        }
        return next
      })
      startTimer(id, duration)
    },
    [startTimer],
  )

  const contextValue = useMemo(() => ({ push }), [push])

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div
        className="fixed bottom-24 lg:bottom-6 right-4 z-[60] flex flex-col gap-2.5 w-[min(360px,calc(100vw-2rem))] pointer-events-none no-print"
      >
        {items.map(t => {
          const Icon =
            t.tone === 'achievement'
              ? Trophy
              : t.tone === 'success'
                ? CheckCircle2
                : t.tone === 'danger' || t.tone === 'warning'
                  ? AlertCircle
                  : Info
          const accent =
            t.tone === 'achievement'
              ? 'border-[var(--warning)]/60 bg-[var(--surface)]'
              : t.tone === 'success'
                ? 'border-[var(--success)]/45 bg-[var(--surface)]'
                : t.tone === 'danger'
                  ? 'border-[var(--danger)]/45 bg-[var(--surface)]'
                  : t.tone === 'warning'
                    ? 'border-[var(--warning)]/45 bg-[var(--surface)]'
                    : 'border-[var(--line-strong)] bg-[var(--surface)]'
          const iconCls =
            t.tone === 'achievement' || t.tone === 'warning'
              ? 'text-[var(--warning)]'
              : t.tone === 'success'
                ? 'text-[var(--success)]'
                : t.tone === 'danger'
                  ? 'text-[var(--danger)]'
                  : 'text-[var(--action)]'

          return (
            <div
              key={t.id}
              role={t.tone === 'danger' ? 'alert' : 'status'}
              aria-live={t.tone === 'danger' ? 'assertive' : 'polite'}
              aria-atomic="true"
              onMouseEnter={() => pauseTimer(t.id)}
              onMouseLeave={() => resumeTimer(t.id)}
              onFocus={() => pauseTimer(t.id)}
              onBlur={e => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  resumeTimer(t.id)
                }
              }}
              className={`toast-enter pointer-events-auto rounded-2xl border px-4 py-3 shadow-[var(--shadow-md)] flex items-start gap-3 ${accent}`}
            >
              <Icon size={18} className={`shrink-0 mt-0.5 ${iconCls}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[var(--ink)]">{t.title}</div>
                {t.description && (
                  <div className="text-xs text-[var(--muted)] mt-0.5">{t.description}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => remove(t.id)}
                aria-label="Dismiss notification"
                className="min-w-[44px] min-h-[44px] -mr-2.5 -my-2 inline-flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-alt)] cursor-pointer rounded-lg shrink-0"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}
