export function ProgressRing({
  value,
  size = 56,
  stroke = 5.5,
  label,
  hasData = true,
  tone = 'action',
}: {
  value: number
  size?: number
  stroke?: number
  label: string
  hasData?: boolean
  tone?: 'action' | 'success' | 'warning' | 'danger'
}) {
  const clamped = Math.max(0, Math.min(100, value))
  const r = (size - stroke) / 2
  const circ = 2 * Math.PI * r
  const offset = circ - (clamped / 100) * circ

  const strokeColor =
    tone === 'success'
      ? 'var(--success)'
      : tone === 'warning'
        ? 'var(--warning)'
        : tone === 'danger'
          ? 'var(--danger)'
          : 'var(--action)'

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0 tabular-nums"
      style={{ width: size, height: size }}
      role="img"
      aria-label={hasData ? `${label}: ${clamped.toFixed(1)}%` : `${label}: not started`}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--surface-alt)"
          strokeWidth={stroke}
        />
        {hasData && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-[480ms] motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]"
          />
        )}
      </svg>
      <span
        className="absolute font-bold text-[var(--ink)] tracking-tight"
        style={{ fontSize: size >= 62 ? '0.82rem' : '0.72rem' }}
      >
        {hasData ? `${Math.round(clamped)}%` : '–'}
      </span>
    </div>
  )
}
