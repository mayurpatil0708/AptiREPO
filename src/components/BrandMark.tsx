import { useId } from 'react'

export function BrandMark({ size = 36, className = '' }: { size?: number; className?: string }) {
  const gradId = useId()
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3155E7" />
          <stop offset="52%" stopColor="#4338CA" />
          <stop offset="100%" stopColor="#7C3AED" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gradId})`} />
      <rect x="14" y="37" width="9" height="14" rx="3" fill="#FFFFFF" fillOpacity="0.48" />
      <rect x="27" y="28" width="9" height="23" rx="3" fill="#FFFFFF" fillOpacity="0.76" />
      <rect x="40" y="18" width="9" height="33" rx="3" fill="#FFFFFF" />
      <path
        d="M17 29L29.5 18L36.5 23L47.5 12"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="11.5" r="3" fill="#A5F3FC" />
    </svg>
  )
}
