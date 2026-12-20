import { Link, useRouteError } from 'react-router-dom'
import { AlertTriangle, Home } from 'lucide-react'
import { Button } from '../components/Button.tsx'

export function RouteError() {
  const err = useRouteError()
  const msg = err instanceof Error ? err.message : 'Something unexpected happened while loading this screen.'

  return (
    <div className="min-h-dvh flex items-center justify-center p-6 bg-[var(--canvas)] text-[var(--ink)]">
      <div className="surface-card p-8 max-w-lg w-full text-center space-y-4">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[var(--danger-bg)] text-[var(--danger)]">
          <AlertTriangle size={24} aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold m-0">Page could not be loaded</h1>
        <p className="text-sm text-[var(--muted)] m-0">{msg}</p>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload app
          </Button>
          <Link
            to="/"
            className="btn-touch inline-flex items-center gap-2 px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)]"
          >
            <Home size={16} aria-hidden="true" /> Home
          </Link>
        </div>
      </div>
    </div>
  )
}
