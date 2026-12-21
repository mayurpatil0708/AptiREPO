import React from 'react'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading = false, disabled, className = '', children, ...props },
  ref,
) {
  const base =
    'inline-flex items-center justify-center gap-2 font-semibold rounded-xl border transition-all duration-150 cursor-pointer select-none active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 text-center sm:whitespace-nowrap'

  const sizes: Record<string, string> = {
    sm: 'text-sm px-3 py-1.5 min-h-[44px]',
    md: 'text-sm px-4 py-2 min-h-[44px]',
    lg: 'text-sm sm:text-base px-5 py-2.5 min-h-[48px]',
  }

  const variants: Record<string, string> = {
    primary: 'bg-[var(--action)] text-[var(--on-action)] border-transparent btn-primary-glow',
    secondary:
      'bg-[var(--surface)] text-[var(--ink)] border-[var(--line)] hover:bg-[var(--surface-alt)] hover:border-[var(--line-strong)] shadow-[var(--shadow-xs)]',
    ghost: 'bg-transparent text-[var(--ink)] border-transparent hover:bg-[var(--surface-alt)]',
    danger: 'bg-[var(--danger)] text-[var(--on-danger)] border-transparent hover:opacity-92',
  }

  return (
    <button
      ref={ref}
      type={props.type ?? 'button'}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"
        />
      )}
      {children}
    </button>
  )
})
