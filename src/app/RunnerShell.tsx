import React from 'react'

export function RunnerShell({
  title,
  subtitle,
  saveStatus,
  progressPct,
  headerRight,
  children,
}: {
  title: string
  subtitle?: string
  saveStatus?: 'saved' | 'saving' | 'error'
  progressPct?: number
  headerRight?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="min-h-dvh flex flex-col text-[var(--ink)]">
      <a href="#runner-main" className="skip-link">
        Skip to question
      </a>
      <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-sm">
        <div className="max-w-[1200px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <img src="./favicon.svg" alt="" className="w-6 h-6 rounded-md hidden sm:block shrink-0" />
            <div className="min-w-0 flex-1">
              <h1 className="text-[14px] sm:text-[15px] font-bold text-[var(--ink)] truncate m-0 leading-tight">
                {title}
              </h1>
              <div className="flex items-center gap-2 text-[12px] text-[var(--muted)] leading-tight mt-0.5">
                {subtitle && <span className="tabular-nums font-medium truncate">{subtitle}</span>}
                {saveStatus && (
                  <span
                    className={`inline-flex items-center gap-1 font-medium shrink-0 ${
                      saveStatus === 'error'
                        ? 'text-[var(--danger)]'
                        : saveStatus === 'saving'
                          ? 'text-[var(--warning)]'
                          : 'text-[var(--success)]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        saveStatus === 'error'
                          ? 'bg-[var(--danger)]'
                          : saveStatus === 'saving'
                            ? 'bg-[var(--warning)]'
                            : 'bg-[var(--success)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="sr-only sm:not-sr-only">
                      {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Save error' : 'Saved'}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">{headerRight}</div>
        </div>
        {progressPct !== undefined && (
          <div className="w-full h-[3px] bg-[var(--surface-alt)]" aria-hidden="true">
            <div
              className="h-full bg-[var(--action)] transition-[width] duration-200 ease-out"
              style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
            />
          </div>
        )}
      </header>
      <main id="runner-main" className="page-enter flex-1 max-w-[1200px] w-full mx-auto px-3.5 sm:px-6 pt-4 sm:pt-6">
        {children}
      </main>
    </div>
  )
}
