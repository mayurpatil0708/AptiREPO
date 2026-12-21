import { useCatalog } from '../hooks/useCatalog.ts'
import { TestForm } from '../features/exam/TestForm.tsx'
import { Banner, SkeletonCard } from '../components/Status.tsx'
import { Button } from '../components/Button.tsx'

export default function MockSetup() {
  const { manifest, loading, error, retry } = useCatalog()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--ink)] tracking-tight m-0">
          Mock Test
        </h1>
        <p className="text-[14px] text-[var(--muted)] mt-1 m-0">
          Timed practice simulation with one continuous clock and sealed answers until submission. Unofficial practice format — not an official CDAC or company exam pattern.
        </p>
      </div>

      <section aria-label="Mock test overview" className="surface-card p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
          <div className="p-3 rounded-xl bg-[var(--surface-alt)]">
            <div className="text-[12px] font-medium text-[var(--muted)]">Default length</div>
            <div className="text-[16px] font-bold text-[var(--ink)] mt-0.5">60 questions</div>
            <div className="text-[12px] text-[var(--muted)]">30 Quant · 30 Reasoning</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--surface-alt)]">
            <div className="text-[12px] font-medium text-[var(--muted)]">Duration &amp; pace</div>
            <div className="text-[16px] font-bold text-[var(--ink)] mt-0.5">60 min</div>
            <div className="text-[12px] text-[var(--muted)]">60 s per question avg</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--surface-alt)]">
            <div className="text-[12px] font-medium text-[var(--muted)]">Marking scheme</div>
            <div className="text-[16px] font-bold text-[var(--ink)] mt-0.5">+1 / −0.25</div>
            <div className="text-[12px] text-[var(--muted)]">0 for unattempted</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--surface-alt)]">
            <div className="text-[12px] font-medium text-[var(--muted)]">Difficulty mix</div>
            <div className="text-[16px] font-bold text-[var(--ink)] mt-0.5">All levels</div>
            <div className="text-[12px] text-[var(--muted)]">Easy, Medium &amp; Hard</div>
          </div>
        </div>
        <p className="text-[13px] text-[var(--muted)] m-0 leading-relaxed">
          Instructions: The clock begins as soon as you press Start and continues across page refreshes or closed tabs. Answers and explanations stay hidden until you submit or time expires. Use Mark for review to revisit tricky questions before finishing.
        </p>
      </section>

      {loading && !manifest && <SkeletonCard lines={6} />}
      {error && !manifest && (
        <Banner tone="danger" title="Catalog unavailable" action={<Button size="sm" onClick={retry}>Retry</Button>}>
          {error}
        </Banner>
      )}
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
