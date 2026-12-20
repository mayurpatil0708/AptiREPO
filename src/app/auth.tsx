import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { db, setActiveUserScope } from '../store/db.ts'
import { applyPreferencesToDOM, getSettings, writePrefsMirror } from '../store/preferences.ts'
import { DEFAULT_PROFILE, saveProfile } from '../store/profile.ts'
import { reconcileAllOpenDeadlines } from '../store/repository.ts'
import { BrandMark } from '../components/BrandMark.tsx'
import LoginPage from '../pages/LoginPage.tsx'

export interface AuthUser {
  id: 'mayur' | 'sakshi'
  name: string
  email: string
}

interface AuthContextValue {
  user: AuthUser
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue | null {
  return useContext(AuthContext)
}

async function activateUserWorkspace(user: AuthUser): Promise<void> {
  setActiveUserScope(user.id)
  try {
    const settings = await getSettings()
    applyPreferencesToDOM(settings)
    writePrefsMirror(settings)
  } catch {
    // fallback to default DOM theme
  }
  try {
    const existingProfile = await db.profile.get('profile')
    if (!existingProfile) {
      await saveProfile({ ...DEFAULT_PROFILE, name: user.name })
    } else if (!existingProfile.name.trim()) {
      await saveProfile({ name: user.name })
    }
  } catch {
    // ignore profile seed error
  }
  reconcileAllOpenDeadlines().catch(() => {})
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<'checking' | 'unauthenticated' | 'authenticated'>('checking')
  const [user, setUser] = useState<AuthUser | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('./api/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(async res => {
        if (cancelled) return
        if (res.status === 500) {
          const data = (await res.json().catch(() => ({}))) as { error?: string }
          setConfigError(data.error ?? 'Authentication is not configured on this server.')
          setStatus('unauthenticated')
          return
        }
        if (!res.ok) {
          setStatus('unauthenticated')
          return
        }
        const data = (await res.json()) as { authenticated?: boolean; user?: AuthUser }
        if (data.authenticated && data.user) {
          await activateUserWorkspace(data.user)
          if (cancelled) return
          setUser(data.user)
          setStatus('authenticated')
        } else {
          setStatus('unauthenticated')
        }
      })
      .catch(() => {
        if (cancelled) return
        setConfigError('Unable to reach authentication service. Please check your connection and try again.')
        setStatus('unauthenticated')
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (status !== 'authenticated') return
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    const onChange = () => {
      if (document.documentElement.getAttribute('data-theme-pref') === 'system') {
        getSettings().then(applyPreferencesToDOM).catch(() => {})
      }
    }
    mq?.addEventListener?.('change', onChange)
    return () => mq?.removeEventListener?.('change', onChange)
  }, [status])

  const handleLoginSuccess = useCallback(async (authedUser: AuthUser) => {
    setConfigError(null)
    await activateUserWorkspace(authedUser)
    setUser(authedUser)
    setStatus('authenticated')
  }, [])

  const logout = useCallback(async () => {
    try {
      await fetch('./api/logout', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
      })
    } catch {
      // still clear local active workspace state
    }
    try {
      db.close()
    } catch {
      // ignore close errors
    }
    try {
      sessionStorage.clear()
    } catch {
      // ignore storage errors
    }
    const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
    window.location.assign(base)
  }, [])

  if (status === 'checking') {
    return (
      <main
        className="min-h-dvh flex flex-col items-center justify-center gap-3 p-6 bg-[var(--bg)] text-[var(--ink)]"
        role="status"
        aria-busy="true"
        aria-label="Verifying session"
      >
        <BrandMark size={40} />
        <p className="text-sm font-medium text-[var(--muted)] m-0">Checking access…</p>
      </main>
    )
  }

  if (status !== 'authenticated' || !user) {
    return <LoginPage initialError={configError} onSuccess={handleLoginSuccess} />
  }

  return (
    <AuthContext.Provider value={{ user, logout }}>
      {children}
    </AuthContext.Provider>
  )
}
