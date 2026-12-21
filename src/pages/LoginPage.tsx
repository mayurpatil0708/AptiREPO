import React, { useId, useRef, useState } from 'react'
import { AlertCircle, ArrowLeft, Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react'
import type { AuthUser } from '../app/auth.tsx'
import { BrandMark } from '../components/BrandMark.tsx'
import { HeroIllustration } from '../components/HeroIllustration.tsx'
import { Button } from '../components/Button.tsx'

export default function LoginPage({
  initialError,
  reauthMode = false,
  onCancelReauth,
  onSuccess,
}: {
  initialError?: string | null
  reauthMode?: boolean
  onCancelReauth?: () => void
  onSuccess: (user: AuthUser, expiresAt?: number | null) => Promise<void>
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(initialError ?? null)
  const errorId = useId()
  const errorRef = useRef<HTMLDivElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)

  const showError = (msg: string) => {
    setError(msg)
    window.requestAnimationFrame(() => errorRef.current?.focus())
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (submitting) return
    const trimmedEmail = email.trim()
    if (!trimmedEmail || !password) {
      showError('Please enter both your email address and password.')
      if (!trimmedEmail) emailRef.current?.focus()
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      showError('Please enter a valid email address.')
      emailRef.current?.focus()
      return
    }

    setSubmitting(true)
    setError(null)
    let res: Response
    let data: {
      authenticated?: boolean
      user?: AuthUser
      expiresAt?: number | null
      error?: string
    } = {}

    try {
      res = await fetch('./api/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail, password }),
        signal: AbortSignal.timeout(12_000),
      })
      data = (await res.json().catch(() => ({}))) as typeof data
    } catch {
      showError('Could not reach the login server. Please check your connection and try again.')
      setSubmitting(false)
      return
    }

    if (!res.ok || !data.authenticated || !data.user) {
      setPassword('')
      if (res.status === 429) {
        showError(data.error ?? 'Too many sign-in attempts. Please wait a few minutes and try again.')
      } else {
        showError(data.error ?? 'Access denied. Invalid email or password.')
      }
      setSubmitting(false)
      return
    }

    try {
      await onSuccess(data.user, data.expiresAt)
    } catch {
      showError('Signed in, but could not initialize your local workspace. Please reload and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="min-h-dvh grid grid-cols-1 lg:grid-cols-12 bg-[var(--canvas)] text-[var(--ink)]">
      {/* Desktop Deep-Navy Mathematics Studio Panel */}
      <aside className="hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between p-10 xl:p-14 bg-[#0f1a33] text-white border-r border-[var(--line)]">
        <div className="flex items-center gap-3.5">
          <BrandMark size={40} />
          <div>
            <div className="font-display text-lg font-bold leading-tight tracking-tight text-white">
              CCPP Aptitude Studio
            </div>
            <div className="text-[13px] text-slate-300">CDAC Campus Placement Prep</div>
          </div>
        </div>

        <div className="space-y-6 max-w-xl">
          <HeroIllustration mode="login" className="w-full max-w-[460px]" />
          <div className="space-y-2">
            <p className="font-display text-2xl xl:text-[1.75rem] font-bold leading-snug tracking-tight text-white m-0">
              Focused Quantitative &amp; Reasoning mastery, built for daily practice.
            </p>
            <p className="text-sm text-slate-300 leading-relaxed m-0 max-w-md">
              Verified question bank, timed mock exams, spaced repetition, mistake tracking, and detailed performance analytics.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[13px] text-slate-300">
          <ShieldCheck size={16} aria-hidden="true" className="shrink-0 text-blue-300" />
          <span>Authorized private workspace · Progress stays on your device</span>
        </div>
      </aside>

      {/* Sign-In Form Column */}
      <div className="lg:col-span-6 xl:col-span-5 flex items-center justify-center p-4 sm:p-8 lg:p-12">
        <div className="w-full max-w-[420px] space-y-6">
          <div className="flex flex-col items-center lg:items-start text-center lg:text-left gap-2">
            <div className="lg:hidden">
              <BrandMark size={40} />
            </div>
            <p className="lg:hidden text-xs font-semibold uppercase tracking-wider text-[var(--muted)] m-0">
              CCPP Aptitude Studio
            </p>
          </div>

          <section className="hero-card p-5 sm:p-8 space-y-5">
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--ink)] m-0">
                {reauthMode ? 'Re-authenticate' : 'Sign in'}
              </h1>
              <p className="text-sm text-[var(--muted)] leading-relaxed m-0">
                {reauthMode
                  ? 'Confirm your credentials to continue without losing local progress.'
                  : 'Enter your authorized email and password to open your study workspace.'}
              </p>
            </div>

            {error && (
              <div
                ref={errorRef}
                id={errorId}
                role="alert"
                tabIndex={-1}
                className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger)]/40 text-[var(--danger)] text-sm font-medium focus:outline-2 focus:outline-[var(--focus)]"
              >
                <AlertCircle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="login-email" className="block text-sm font-semibold text-[var(--ink)]">
                  Email address
                </label>
                <div className="relative">
                  <Mail
                    size={16}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    ref={emailRef}
                    id="login-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId : undefined}
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[48px] pl-10 pr-3.5 rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] text-base text-[var(--ink)] placeholder:text-[var(--muted)]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-password" className="block text-sm font-semibold text-[var(--ink)]">
                  Password
                </label>
                <div className="relative">
                  <Lock
                    size={16}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId : undefined}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full min-h-[48px] pl-10 pr-12 rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] text-base text-[var(--ink)] placeholder:text-[var(--muted)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-alt)] cursor-pointer border-0 bg-transparent"
                  >
                    {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={submitting}
                className="w-full brand-button border-0 min-h-[48px] justify-center"
              >
                {reauthMode ? 'Continue session' : 'Sign in'}
              </Button>

              {reauthMode && onCancelReauth && (
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  onClick={onCancelReauth}
                  className="w-full justify-center min-h-[44px]"
                >
                  <ArrowLeft size={16} aria-hidden="true" />
                  <span>Return to workspace</span>
                </Button>
              )}
            </form>

            <p className="lg:hidden flex items-center justify-center gap-1.5 text-xs text-[var(--muted)] m-0 pt-1">
              <ShieldCheck size={14} aria-hidden="true" className="shrink-0" />
              <span>Private workspace · Authorized access only</span>
            </p>
          </section>
        </div>
      </div>
    </main>
  )
}
