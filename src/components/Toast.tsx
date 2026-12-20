import React, { createContext, useCallback, useContext, useState } from 'react'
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

const ToastContext = createContext<ToastContextValue>({ push: () => {} })

export function useToast() {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])

  const remove = useCallback((id: string) => {
    setItems(prev => prev.filter(t => t.id !== id))
  }, [])

  const push = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setItems(prev => [...prev.slice(-3), { ...toast, id }])
      window.setTimeout(() => remove(id), toast.tone === 'achievement' ? 5000 : 3200)
    },
    [remove],
  )

  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="fixed top-16 lg:top-4 right-4 z-[60] flex flex-col gap-2.5 w-[min(360px,calc(100vw-2rem))] pointer-events-none no-print"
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
              role="status"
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
                className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer p-0.5 rounded-lg"
              >
                <X size={15} />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}
