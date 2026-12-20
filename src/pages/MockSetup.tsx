import { useCatalog } from '../hooks/useCatalog.ts'
import { TestForm } from '../features/exam/TestForm.tsx'
import { Banner, SkeletonCard } from '../components/Status.tsx'

export default function MockSetup() {
  const { manifest, loading, error } = useCatalog()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--ink)] tracking-tight m-0">
          Tests
        </h1>
        <p className="text-[14px] text-[var(--muted)] mt-1 m-0">
          Timed practice simulation with one continuous clock and sealed answers until submission. Not an official CDAC or company exam pattern.
        </p>
      </div>

      {loading && !manifest && <SkeletonCard lines={6} />}
      {error && !manifest && <Banner tone="danger">{error}</Banner>}
      {manifest && (
        <TestForm
          manifest={manifest}
          mode="mock"
          title="CCPP Full Mock"
          initialQuantCount={30}
          initialReasonCount={30}
          initialLevels={['easy', 'medium', 'hard']}
          initialDuration={60}
          initialPenalty="0.25"
          requireBothSections
        />
      )}
    </div>
  )
}
