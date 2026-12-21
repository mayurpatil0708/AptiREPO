import React, { useEffect, useRef } from 'react'
import { AlertCircle, CheckCircle2, Info } from 'lucide-react'

export function LiveRegion({
  message,
  assertive = false,
  seq,
}: {
  message: string
  assertive?: boolean
  seq?: number
}) {
  const flipRef = useRef(false)
  useEffect(() => {
    if (message) flipRef.current = !flipRef.current
  }, [message, seq])

  // Alternate a trailing zero-width space so identical consecutive announcements re-trigger AT
  const rendered = message ? (flipRef.current ? `${message}\u200B` : message) : ''

  return (
    <div
      role={assertive ? 'alert' : 'status'}
      aria-live={assertive ? 'assertive' : 'polite'}
      aria-atomic="true"
      className="sr-only"
    >
      {rendered}
    </div>
  )
}

export function Banner({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success'
  title?: string
  children: React.ReactNode
  action?: React.ReactNode
}) {
  const styles: Record<string, string> = {
    info: 'bg-[var(--action-soft)] border-[var(--action)]/30 text-[var(--ink)]',
    warning: 'bg-[var(--warning-bg)] border-[var(--warning)]/40 text-[var(--ink)]',
    danger: 'bg-[var(--danger-bg)] border-[var(--danger)]/40 text-[var(--ink)]',
    success: 'bg-[var(--success-bg)] border-[var(--success)]/40 text-[var(--ink)]',
  }
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertCircle
  const iconColor =
    tone === 'success'
      ? 'text-[var(--success)]'
      : tone === 'danger'
        ? 'text-[var(--danger)]'
        : tone === 'warning'
          ? 'text-[var(--warning)]'
          : 'text-[var(--action)]'

  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-xl border px-4 py-3 flex flex-wrap items-start justify-between gap-3 ${styles[tone]}`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <Icon size={18} className={`shrink-0 mt-0.5 ${iconColor}`} aria-hidden="true" />
        <div className="text-sm min-w-0 flex-1 [overflow-wrap:anywhere] break-words">
          {title && <div className="font-semibold mb-0.5">{title}</div>}
          <div>{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

export function EmptyState({
  title,
  description,
  action,
  headingAs = 'h2',
}: {
  title: string
  description: string
  action?: React.ReactNode
  headingAs?: 'h1' | 'h2' | 'h3'
}) {
  const Heading = headingAs
  return (
    <div className="surface-card p-8 text-center">
      <Heading className="text-lg font-bold text-[var(--ink)] m-0">{title}</Heading>
      <p className="text-sm text-[var(--muted)] mt-1.5 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-4 flex justify-center gap-2 flex-wrap">{action}</div>}
    </div>
  )
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div className="surface-card p-5 animate-pulse space-y-3" role="status" aria-label="Loading">
      <span className="sr-only">Loading…</span>
      <div className="h-4 w-1/3 rounded bg-[var(--surface-alt)]" aria-hidden="true" />
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className={`h-3 rounded bg-[var(--surface-alt)] ${i === lines - 1 ? 'w-2/3' : 'w-full'}`}
        />
      ))}
    </div>
  )
}
