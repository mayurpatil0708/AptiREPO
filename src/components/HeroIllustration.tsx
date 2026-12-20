import { useId } from 'react'

export interface HeroIllustrationProps {
  /**
   * - `intro`: Learning journey preview (3 distinct outlined geometric checkpoints).
   * - `progress`: Fills ONLY real completed segments (0..3) based on today's actual plan.
   * - `complete`: Briefly draws the completed path on Results (respects reduced motion).
   */
  mode?: 'intro' | 'progress' | 'complete'
  completedCount?: number
  totalCount?: number
  className?: string
  compact?: boolean
}

/**
 * Signature Precision Geometry SVG graphic: a coordinate grid carrying a path
 * through three distinct geometric checkpoints — Triangle (Start), Circle (Practice),
 * and Diamond (Mastery). Always aria-hidden; equivalent text lives beside it.
 */
export function HeroIllustration({
  mode = 'intro',
  completedCount = 0,
  totalCount = 3,
  className = '',
  compact = false,
}: HeroIllustrationProps) {
  const uid = useId()
  const gridId = `${uid}-grid`
  const clampedTotal = Math.max(1, Math.min(3, totalCount))
  const clampedDone = mode === 'complete' ? clampedTotal : Math.max(0, Math.min(clampedTotal, completedCount))

  // Path lengths across the 2 segments connecting the 3 checkpoints:
  // P1 (58, 128) -> P2 (180, 74) -> P3 (302, 50)
  const fullPathD = 'M 58 128 C 106 128, 130 74, 180 74 C 228 74, 254 50, 302 50'
  const seg1D = 'M 58 128 C 106 128, 130 74, 180 74'
  const seg2D = 'M 180 74 C 228 74, 254 50, 302 50'

  const showSeg1 = mode !== 'intro' && clampedDone >= (clampedTotal >= 2 ? 2 : 1)
  const showSeg2 = mode !== 'intro' && clampedDone >= clampedTotal && clampedTotal >= 2
  const fill1 = mode !== 'intro' && clampedDone >= 1
  const fill2 = mode !== 'intro' && clampedDone >= 2
  const fill3 = mode !== 'intro' && clampedDone >= clampedTotal && (clampedDone >= 3 || mode === 'complete')

  const drawCls = mode === 'complete' ? 'signature-draw' : ''

  return (
    <svg
      viewBox={compact ? '20 18 320 140' : '0 0 360 180'}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <pattern id={gridId} width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M 24 0 L 0 0 0 24" fill="none" stroke="var(--grid-ink)" strokeWidth="1" />
        </pattern>
      </defs>

      {/* Coordinate paper field */}
      <rect x="8" y="8" width="344" height="164" rx="16" fill={`url(#${gridId})`} />
      <rect x="8" y="8" width="344" height="164" rx="16" stroke="var(--line)" strokeWidth="1" />

      {/* Faint axes */}
      <line x1="28" y1="146" x2="332" y2="146" stroke="var(--line-strong)" strokeWidth="1" />
      <line x1="36" y1="24" x2="36" y2="154" stroke="var(--line-strong)" strokeWidth="1" />

      {/* Base dashed geometric guide path */}
      <path
        d={fullPathD}
        stroke="var(--line-strong)"
        strokeWidth="2"
        strokeDasharray="5 6"
        strokeLinecap="round"
      />

      {/* Completed segments — strictly real progress only */}
      {showSeg1 && (
        <path
          d={seg1D}
          stroke="var(--action)"
          strokeWidth="2.8"
          strokeLinecap="round"
          className={drawCls}
        />
      )}
      {showSeg2 && (
        <path
          d={seg2D}
          stroke="var(--success)"
          strokeWidth="2.8"
          strokeLinecap="round"
          className={drawCls}
        />
      )}

      {/* Subtle geometric construction ticks */}
      <line x1="58" y1="142" x2="58" y2="150" stroke="var(--line-strong)" strokeWidth="1.2" />
      <line x1="180" y1="142" x2="180" y2="150" stroke="var(--line-strong)" strokeWidth="1.2" />
      <line x1="302" y1="142" x2="302" y2="150" stroke="var(--line-strong)" strokeWidth="1.2" />

      {/* Checkpoint 1: Triangle */}
      <g transform="translate(58, 128)">
        <polygon
          points="0,-13 13,10 -13,10"
          fill={fill1 ? 'var(--action)' : 'var(--surface)'}
          stroke={fill1 ? 'var(--action)' : 'var(--ink)'}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {fill1 && (
          <circle cx="0" cy="2" r="2.6" fill="var(--on-action)" />
        )}
      </g>

      {/* Checkpoint 2: Circle */}
      <g transform="translate(180, 74)">
        <circle
          cx="0"
          cy="0"
          r="12"
          fill={fill2 ? 'var(--action)' : 'var(--surface)'}
          stroke={fill2 ? 'var(--action)' : 'var(--ink)'}
          strokeWidth="2"
        />
        {fill2 ? (
          <path d="M -4.5 0 L -1.5 3 L 4.5 -3" stroke="var(--on-action)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <circle cx="0" cy="0" r="3" fill="var(--line-strong)" />
        )}
      </g>

      {/* Checkpoint 3: Diamond */}
      <g transform="translate(302, 50)">
        <polygon
          points="0,-13 13,0 0,13 -13,0"
          fill={fill3 ? 'var(--success)' : 'var(--surface)'}
          stroke={fill3 ? 'var(--success)' : 'var(--ink)'}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {fill3 ? (
          <path d="M -4.5 0 L -1.5 3 L 4.5 -3" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <rect x="-2.5" y="-2.5" width="5" height="5" fill="var(--line-strong)" transform="rotate(45)" />
        )}
      </g>
    </svg>
  )
}
