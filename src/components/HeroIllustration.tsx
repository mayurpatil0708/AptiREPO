import { useId } from 'react'

export interface HeroIllustrationProps {
  /**
   * - `login`: Full mathematical studio artwork for the ink-navy desktop sign-in panel.
   * - `intro`: Learning journey preview (3 distinct outlined geometric checkpoints).
   * - `progress`: Fills ONLY real completed segments (0..3) based on today's actual plan.
   * - `complete`: Draws the completed cobalt/mint segment on Results (respects reduced motion).
   */
  mode?: 'login' | 'intro' | 'progress' | 'complete'
  completedCount?: number
  totalCount?: number
  className?: string
  compact?: boolean
}

/**
 * Original coordinate-grid motif with construction arcs and a cobalt line
 * connecting real study milestones (Start triangle -> Practice circle -> Mastery diamond).
 * Always aria-hidden; equivalent progress text lives beside it.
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
  const subGridId = `${uid}-subgrid`

  if (mode === 'login') {
    return (
      <svg
        viewBox="0 0 460 320"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <defs>
          <pattern id={subGridId} width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M 16 0 L 0 0 0 16" fill="none" stroke="rgba(148,163,184,0.08)" strokeWidth="0.75" />
          </pattern>
          <pattern id={gridId} width="64" height="64" patternUnits="userSpaceOnUse">
            <rect width="64" height="64" fill={`url(#${subGridId})`} />
            <path d="M 64 0 L 0 0 0 64" fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="1" />
          </pattern>
        </defs>

        <rect x="8" y="8" width="444" height="304" rx="18" fill="#0d172c" />
        <rect x="8" y="8" width="444" height="304" rx="18" fill={`url(#${gridId})`} />
        <rect x="8" y="8" width="444" height="304" rx="18" stroke="rgba(148,163,184,0.22)" strokeWidth="1" />

        {/* Coordinate axes */}
        <line x1="48" y1="258" x2="412" y2="258" stroke="rgba(226,232,240,0.28)" strokeWidth="1.2" />
        <line x1="64" y1="36" x2="64" y2="274" stroke="rgba(226,232,240,0.28)" strokeWidth="1.2" />
        <path d="M 406 253 L 414 258 L 406 263" stroke="rgba(226,232,240,0.28)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M 59 42 L 64 34 L 69 42" stroke="rgba(226,232,240,0.28)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />

        {/* Compass construction arcs */}
        <path d="M 64 258 A 145 145 0 0 1 209 113" stroke="rgba(92,130,255,0.24)" strokeWidth="1.2" strokeDasharray="4 6" />
        <path d="M 110 258 A 230 230 0 0 1 340 28" stroke="rgba(52,211,153,0.16)" strokeWidth="1.1" strokeDasharray="4 7" />
        <circle cx="242" cy="154" r="68" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
        <circle cx="242" cy="154" r="102" stroke="rgba(148,163,184,0.09)" strokeWidth="1" strokeDasharray="2 5" />

        {/* Projection guides */}
        <line x1="112" y1="224" x2="112" y2="258" stroke="rgba(148,163,184,0.25)" strokeWidth="1" strokeDasharray="3 4" />
        <line x1="242" y1="154" x2="242" y2="258" stroke="rgba(148,163,184,0.25)" strokeWidth="1" strokeDasharray="3 4" />
        <line x1="368" y1="86" x2="368" y2="258" stroke="rgba(148,163,184,0.25)" strokeWidth="1" strokeDasharray="3 4" />
        <line x1="64" y1="86" x2="368" y2="86" stroke="rgba(52,211,153,0.18)" strokeWidth="1" strokeDasharray="3 5" />

        {/* Right-angle marker at origin */}
        <polyline points="64,244 78,244 78,258" stroke="rgba(226,232,240,0.22)" strokeWidth="1" fill="none" />

        {/* Primary cobalt & mint progression curve */}
        <path
          d="M 112 224 C 166 224, 188 154, 242 154"
          stroke="#5c82ff"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          d="M 242 154 C 296 154, 314 86, 368 86"
          stroke="#34d399"
          strokeWidth="3.2"
          strokeLinecap="round"
        />

        {/* Subtle geometric chord */}
        <line x1="112" y1="224" x2="368" y2="86" stroke="rgba(226,232,240,0.13)" strokeWidth="1" strokeDasharray="2 4" />

        {/* Node 1: Start Triangle */}
        <g transform="translate(112, 224)">
          <circle r="22" fill="rgba(92,130,255,0.14)" />
          <polygon points="0,-13 13,10 -13,10" fill="#3155e7" stroke="#93b4ff" strokeWidth="1.8" strokeLinejoin="round" />
        </g>

        {/* Node 2: Practice Circle */}
        <g transform="translate(242, 154)">
          <circle r="23" fill="rgba(92,130,255,0.14)" />
          <circle r="12.5" fill="#111b30" stroke="#7aa3ff" strokeWidth="2.4" />
          <circle r="4" fill="#34d399" />
        </g>

        {/* Node 3: Mastery Diamond */}
        <g transform="translate(368, 86)">
          <circle r="24" fill="rgba(52,211,153,0.16)" />
          <polygon points="0,-14 14,0 0,14 -14,0" fill="#34d399" stroke="#d1fae5" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M -5 0 L -1.5 3.5 L 5 -3.5" stroke="#091021" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </g>

        {/* Axis tick labels (abstract coordinates) */}
        <text x="112" y="276" textAnchor="middle" fill="rgba(203,213,225,0.65)" fontSize="10" fontFamily="ui-monospace, monospace">I</text>
        <text x="242" y="276" textAnchor="middle" fill="rgba(203,213,225,0.65)" fontSize="10" fontFamily="ui-monospace, monospace">II</text>
        <text x="368" y="276" textAnchor="middle" fill="rgba(203,213,225,0.65)" fontSize="10" fontFamily="ui-monospace, monospace">III</text>
      </svg>
    )
  }

  const clampedTotal = Math.max(1, Math.min(3, totalCount))
  const clampedDone = mode === 'complete' ? clampedTotal : Math.max(0, Math.min(clampedTotal, completedCount))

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

      {/* Subtle compass construction arcs */}
      <path d="M 58 146 A 92 92 0 0 1 150 54" stroke="var(--grid-ink)" strokeWidth="1.2" strokeDasharray="3 5" />
      <circle cx="180" cy="74" r="38" stroke="var(--grid-ink)" strokeWidth="1" />

      {/* Axes */}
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

      {/* Completed segments — cobalt in light mode, crisp mint in dark mode */}
      {showSeg1 && (
        <path
          d={seg1D}
          stroke="var(--progress-accent)"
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

      {/* Construction ticks */}
      <line x1="58" y1="142" x2="58" y2="150" stroke="var(--line-strong)" strokeWidth="1.2" />
      <line x1="180" y1="142" x2="180" y2="150" stroke="var(--line-strong)" strokeWidth="1.2" />
      <line x1="302" y1="142" x2="302" y2="150" stroke="var(--line-strong)" strokeWidth="1.2" />

      {/* Checkpoint 1: Triangle */}
      <g transform="translate(58, 128)">
        <polygon
          points="0,-13 13,10 -13,10"
          fill={fill1 ? 'var(--progress-accent)' : 'var(--surface)'}
          stroke={fill1 ? 'var(--progress-accent)' : 'var(--ink)'}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {fill1 && <circle cx="0" cy="2" r="2.6" fill="var(--on-action)" />}
      </g>

      {/* Checkpoint 2: Circle */}
      <g transform="translate(180, 74)">
        <circle
          cx="0"
          cy="0"
          r="12"
          fill={fill2 ? 'var(--progress-accent)' : 'var(--surface)'}
          stroke={fill2 ? 'var(--progress-accent)' : 'var(--ink)'}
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
