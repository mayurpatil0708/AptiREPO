import React, { useState } from 'react'
import { AlertCircle, Eye, EyeOff, Lock, Mail } from 'lucide-react'
import type { AuthUser } from '../app/auth.tsx'
import { BrandMark } from '../components/BrandMark.tsx'
import { HeroIllustration } from '../components/HeroIllustration.tsx'
import { Button } from '../components/Button.tsx'

export default function LoginPage({
  initialError,
  onSuccess,
}: {
  initialError?: string | null
  onSuccess: (user: AuthUser) => Promise<void>
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(initialError ?? null)

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (submitting) return
    const trimmedEmail = email.trim()
    if (!trimmedEmail || !password) {
      setError('Please enter both your email address and password.')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('./api/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail, password }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        authenticated?: boolean
        user?: AuthUser
        error?: string
      }
      if (!res.ok || !data.authenticated || !data.user) {
        setPassword('')
        setError(data.error ?? 'Access denied. Invalid email or password.')
        return
      }
      await onSuccess(data.user)
    } catch {
      setError('Could not reach the login server. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="min-h-dvh grid grid-cols-1 lg:grid-cols-12 bg-[var(--canvas)] text-[var(--ink)]">
      {/* Desktop Ink-Navy Mathematics Studio Panel */}
      <aside className="hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between p-10 xl:p-14 bg-[#101c35] text-white">
        <div className="flex items-center gap-3">
          <BrandMark size={38} />
          <div>
            <div className="font-display text-lg font-bold leading-tight tracking-tight">
              CCPP Aptitude Studio
            </div>
            <div className="text-[13px] text-slate-300">Private workspace</div>
          </div>
        </div>

        <div className="space-y-6 max-w-xl">
          <HeroIllustration mode="login" className="w-full max-w-[480px]" />
          <p className="font-display text-2xl xl:text-[1.75rem] font-bold leading-snug tracking-tight text-white m-0">
            Focused Quantitative &amp; Reasoning practice for placement prep.
          </p>
        </div>

        <div className="text-[13px] text-slate-300">
          Authorized access only
        </div>
      </aside>

      {/* Clean Sign-In Form Column (immediately visible on mobile) */}
      <div className="lg:col-span-6 xl:col-span-5 flex items-center justify-center p-5 sm:p-8 lg:p-12">
        <div className="w-full max-w-[420px] space-y-6">
          <div className="lg:hidden text-center space-y-2">
            <div className="inline-flex justify-center">
              <BrandMark size={40} />
            </div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--ink)] m-0">
              CCPP Aptitude Studio
            </h1>
            <p className="text-[13px] text-[var(--muted)] m-0">
              Private workspace. Authorized access only.
            </p>
          </div>

          <section className="hero-card notebook-paper p-6 sm:p-8 space-y-5">
            <div className="space-y-1">
              <h2 className="hidden lg:block font-display text-2xl font-extrabold tracking-tight text-[var(--ink)] m-0">
                Sign in
              </h2>
              <h2 className="lg:hidden text-lg font-bold text-[var(--ink)] m-0">
                Sign in to continue
              </h2>
              <p className="text-[14px] text-[var(--muted)] m-0">
                Enter your registered email and password to unlock your study workspace.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger)]/40 text-[var(--danger)] text-[13px] font-medium"
              >
                <AlertCircle size={17} className="shrink-0 mt-0.5" aria-hidden="true" />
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
                    id="login-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] text-[15px] text-[var(--ink)] placeholder:text-[var(--muted)]"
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
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full min-h-[46px] pl-10 pr-12 rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] text-[15px] text-[var(--ink)] placeholder:text-[var(--muted)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-alt)] cursor-pointer border-0 bg-transparent"
                  >
                    {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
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
                Sign in
              </Button>
            </form>
          </section>
        </div>
      </div>
    </main>
  )
}
