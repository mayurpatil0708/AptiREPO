import { Link } from 'react-router-dom'
import { EmptyState } from '../components/Status.tsx'

export default function NotFound() {
  return (
    <EmptyState
      headingAs="h1"
      title="Page not found"
      description="The link you opened does not match any screen in CCPP Aptitude Studio."
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Link to="/" className="btn-touch inline-flex items-center px-4 rounded-xl bg-[var(--action)] text-[var(--on-action)] text-sm font-semibold no-underline">
            Home
          </Link>
          <Link to="/topics" className="btn-touch inline-flex items-center px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline">
            Topics
          </Link>
          <Link to="/analytics" className="btn-touch inline-flex items-center px-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline">
            Analytics
          </Link>
        </div>
      }
    />
  )
}
