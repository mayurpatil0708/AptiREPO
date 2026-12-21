import React, {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { db, isValidAuthUserId, setActiveUserScope, type AuthUserId } from '../store/db.ts'
import { applyPreferencesToDOM, getSettings, writePrefsMirror } from '../store/preferences.ts'
import { DEFAULT_PROFILE, saveProfile } from '../store/profile.ts'
import { setAuthExpiredHandler } from '../data/loader.ts'
import { BrandMark } from '../components/BrandMark.tsx'

const LoginPage = lazy(() => import('../pages/LoginPage.tsx'))

export type { AuthUserId }

export interface AuthUser {
  id: AuthUserId
  name: string
  email: string
}

export interface AuthContextValue {
  user: AuthUser
  logout: () => Promise<void>
  sessionExpired: boolean
  registerBeforeLogout: (fn: () => void | Promise<void>) => () => void
  recheckSession: () => Promise<boolean>
}

const AuthContext = createContext<AuthContextValue | null>(null)
const AUTH_CHANNEL_NAME = 'ccpp:auth-sync'
const AUTH_STORAGE_EVENT_KEY = 'ccpp:auth-event'
const REVALIDATE_INTERVAL_MS = 5 * 60 * 1000 // 5 minutes
const FETCH_TIMEOUT_MS = 10_000

export function useAuth(): AuthContextValue | null {
  return useContext(AuthContext)
}

function isValidAuthUser(raw: unknown): raw is AuthUser {
  if (!raw || typeof raw !== 'object') return false
  const u = raw as Record<string, unknown>
  return (
    isValidAuthUserId(u.id) &&
    typeof u.name === 'string' &&
    u.name.trim().length > 0 &&
    u.name.length <= 64 &&
    typeof u.email === 'string' &&
    u.email.trim().length > 0 &&
    u.email.length <= 254
  )
}

function broadcastAuthEvent(type: 'logout' | 'login', userId?: AuthUserId): void {
  const payload = { type, userId: userId ?? null, at: Date.now() }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(AUTH_CHANNEL_NAME)
      ch.postMessage(payload)
      ch.close()
    }
  } catch {
    // ignore unsupported BroadcastChannel
  }
  try {
    localStorage.setItem(AUTH_STORAGE_EVENT_KEY, JSON.stringify(payload))
  } catch {
    // ignore storage errors
  }
}

async function activateUserWorkspace(user: AuthUser): Promise<string | null> {
  setActiveUserScope(user.id)
  let warning: string | null = null
  try {
    const settings = await getSettings()
    applyPreferencesToDOM(settings)
    writePrefsMirror(settings)
  } catch {
    warning = 'Could not load display preferences from local device storage.'
  }
  try {
    const existingProfile = await db.profile.get('profile')
    if (!existingProfile) {
      await saveProfile({ ...DEFAULT_PROFILE, name: user.name })
    } else if (!existingProfile.name.trim()) {
      await saveProfile({ name: user.name })
    }
  } catch {
    warning = warning ?? 'Could not initialize your local study profile.'
  }
  try {
    const { reconcileAllOpenDeadlines } = await import('../store/repository.ts')
    await reconcileAllOpenDeadlines()
  } catch {
    // non-fatal during startup; runners reconcile individually
  }
  return warning
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<'checking' | 'unauthenticated' | 'authenticated'>('checking')
  const [user, setUser] = useState<AuthUser | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [reauthOpen, setReauthOpen] = useState(false)
  const [workspaceWarning, setWorkspaceWarning] = useState<string | null>(null)
  const expiresAtRef = useRef<number | null>(null)
  const beforeLogoutRef = useRef<Set<() => void | Promise<void>>>(new Set())
  const loggingOutRef = useRef(false)
  const recheckingRef = useRef(false)
  const activeUserRef = useRef<AuthUser | null>(null)

  activeUserRef.current = user

  const registerBeforeLogout = useCallback((fn: () => void | Promise<void>) => {
    beforeLogoutRef.current.add(fn)
    return () => {
      beforeLogoutRef.current.delete(fn)
    }
  }, [])

  const flushPendingWork = useCallback(async () => {
    const fns = [...beforeLogoutRef.current]
    await Promise.allSettled(fns.map(fn => Promise.resolve().then(fn)))
  }, [])

  const handleForcedLocalLogout = useCallback(async () => {
    if (loggingOutRef.current) return
    loggingOutRef.current = true
    await flushPendingWork()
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
  }, [flushPendingWork])

  const checkMe = useCallback(async (): Promise<{
    kind: 'ok' | 'unauthenticated' | 'error'
    user?: AuthUser
    expiresAt?: number | null
    error?: string
  }> => {
    try {
      const res = await fetch('./api/me', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
      if (res.status === 500) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        return {
          kind: 'error',
          error: data.error ?? 'Authentication service is not configured on this server.',
        }
      }
      if (res.status === 429) {
        return {
          kind: 'error',
          error: 'Too many requests. Please wait a moment and try again.',
        }
      }
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        return {
          kind: 'error',
          error: 'Authentication service is temporarily unavailable. Please try again shortly.',
        }
      }
      if (res.status === 401 || res.status === 403) {
        return { kind: 'unauthenticated' }
      }
      if (!res.ok) {
        return {
          kind: 'error',
          error: 'Unable to verify your session right now. Please try again.',
        }
      }
      const data = (await res.json()) as {
        authenticated?: boolean
        user?: unknown
        expiresAt?: unknown
      }
      if (data.authenticated && isValidAuthUser(data.user)) {
        const expiresAt =
          typeof data.expiresAt === 'number' && Number.isFinite(data.expiresAt)
            ? data.expiresAt
            : null
        return { kind: 'ok', user: data.user, expiresAt }
      }
      return { kind: 'unauthenticated' }
    } catch {
      return {
        kind: 'error',
        error: 'Unable to reach the authentication service. Check your connection and try again.',
      }
    }
  }, [])

  // Initial session check on mount
  useEffect(() => {
    let cancelled = false
    void checkMe().then(async result => {
      if (cancelled) return
      if (result.kind === 'ok' && result.user) {
        expiresAtRef.current = result.expiresAt ?? null
        const warning = await activateUserWorkspace(result.user)
        if (cancelled) return
        setWorkspaceWarning(warning)
        setUser(result.user)
        setSessionExpired(false)
        setStatus('authenticated')
      } else if (result.kind === 'error') {
        setConfigError(result.error ?? 'Authentication service error.')
        setStatus('unauthenticated')
      } else {
        setStatus('unauthenticated')
      }
    })
    return () => {
      cancelled = true
    }
  }, [checkMe])

  // Revalidate active session cleanly without wiping unsaved local progress on expiry
  const recheckSession = useCallback(async (): Promise<boolean> => {
    if (recheckingRef.current || loggingOutRef.current) return !sessionExpired
    recheckingRef.current = true
    try {
      const result = await checkMe()
      if (result.kind === 'ok' && result.user) {
        if (activeUserRef.current && result.user.id !== activeUserRef.current.id) {
          // Account switched in another tab; flush and reload into the new workspace
          await handleForcedLocalLogout()
          return false
        }
        expiresAtRef.current = result.expiresAt ?? null
        setSessionExpired(false)
        setReauthOpen(false)
        return true
      }
      if (result.kind === 'unauthenticated') {
        // Keep current route & local IndexedDB intact so unsaved answers/notes are preserved!
        setSessionExpired(true)
        return false
      }
      // Network error while already authenticated: do NOT kick the student out mid-practice
      return true
    } finally {
      recheckingRef.current = false
    }
  }, [checkMe, handleForcedLocalLogout, sessionExpired])

  // Hook into data loader 401 notifications so protected-data auth expiry triggers safe recovery
  useEffect(() => {
    if (status !== 'authenticated') {
      setAuthExpiredHandler(null)
      return
    }
    setAuthExpiredHandler(() => {
      setSessionExpired(true)
    })
    return () => {
      setAuthExpiredHandler(null)
    }
  }, [status])

  // Revalidate on visibility/focus return + periodic interval
  useEffect(() => {
    if (status !== 'authenticated') return
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void recheckSession()
      }
    }
    const onFocus = () => {
      void recheckSession()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    const timer = window.setInterval(() => {
      const exp = expiresAtRef.current
      if (document.visibilityState === 'visible' || (exp !== null && Date.now() >= exp - 60_000)) {
        void recheckSession()
      }
    }, REVALIDATE_INTERVAL_MS)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.clearInterval(timer)
    }
  }, [status, recheckSession])

  // Cross-tab logout and account-switch synchronization
  useEffect(() => {
    const handleEvent = (data: unknown) => {
      if (!data || typeof data !== 'object') return
      const ev = data as { type?: unknown; userId?: unknown }
      if (ev.type === 'logout' && status === 'authenticated') {
        void handleForcedLocalLogout()
      } else if (
        ev.type === 'login' &&
        status === 'authenticated' &&
        activeUserRef.current &&
        isValidAuthUserId(ev.userId) &&
        ev.userId !== activeUserRef.current.id
      ) {
        void handleForcedLocalLogout()
      }
    }

    let channel: BroadcastChannel | null = null
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(AUTH_CHANNEL_NAME)
        channel.onmessage = msg => handleEvent(msg.data)
      }
    } catch {
      channel = null
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key !== AUTH_STORAGE_EVENT_KEY || !e.newValue) return
      try {
        handleEvent(JSON.parse(e.newValue))
      } catch {
        // ignore malformed storage event
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      channel?.close()
      window.removeEventListener('storage', onStorage)
    }
  }, [status, handleForcedLocalLogout])

  // OS color-scheme listener when theme preference is 'system'
  useEffect(() => {
    if (status !== 'authenticated') return
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    const onChange = () => {
      if (document.documentElement.getAttribute('data-theme-pref') === 'system') {
        getSettings()
          .then(s => {
            if (document.documentElement.getAttribute('data-theme-pref') === 'system') {
              applyPreferencesToDOM(s)
            }
          })
          .catch(() => {})
      }
    }
    mq?.addEventListener?.('change', onChange)
    return () => mq?.removeEventListener?.('change', onChange)
  }, [status])

  const handleLoginSuccess = useCallback(
    async (authedUser: AuthUser, expiresAt?: number | null) => {
      setConfigError(null)
      const wasSameUser = activeUserRef.current?.id === authedUser.id && status === 'authenticated'
      expiresAtRef.current = expiresAt ?? null
      broadcastAuthEvent('login', authedUser.id)
      if (wasSameUser) {
        // In-place re-authentication preserves active route, timers, and unsaved progress!
        setSessionExpired(false)
        setReauthOpen(false)
        return
      }
      const warning = await activateUserWorkspace(authedUser)
      setWorkspaceWarning(warning)
      setUser(authedUser)
      setSessionExpired(false)
      setReauthOpen(false)
      setStatus('authenticated')
    },
    [status],
  )

  const logout = useCallback(async () => {
    if (loggingOutRef.current) return
    loggingOutRef.current = true
    await flushPendingWork()
    try {
      await fetch('./api/logout', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
    } catch {
      // still clear local active session view even if offline
    }
    broadcastAuthEvent('logout', activeUserRef.current?.id)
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
  }, [flushPendingWork])

  const ctxValue = useMemo<AuthContextValue | null>(
    () =>
      user
        ? {
            user,
            logout,
            sessionExpired,
            registerBeforeLogout,
            recheckSession,
          }
        : null,
    [user, logout, sessionExpired, registerBeforeLogout, recheckSession],
  )

  if (status === 'checking') {
    return (
      <main
        className="min-h-dvh flex flex-col items-center justify-center gap-3 p-6 bg-[var(--canvas)] text-[var(--ink)]"
        role="status"
        aria-busy="true"
        aria-label="Verifying session"
      >
        <BrandMark size={40} />
        <p className="text-sm font-medium text-[var(--muted)] m-0">Checking access…</p>
      </main>
    )
  }

  if (status !== 'authenticated' || !user || !ctxValue) {
    return (
      <Suspense
        fallback={
          <main
            className="min-h-dvh flex flex-col items-center justify-center gap-3 p-6 bg-[var(--canvas)] text-[var(--ink)]"
            role="status"
            aria-busy="true"
            aria-label="Loading sign-in"
          >
            <BrandMark size={40} />
            <p className="text-sm font-medium text-[var(--muted)] m-0">Loading…</p>
          </main>
        }
      >
        <LoginPage initialError={configError} onSuccess={handleLoginSuccess} />
      </Suspense>
    )
  }

  if (reauthOpen) {
    return (
      <AuthContext.Provider value={ctxValue}>
        <Suspense
          fallback={
            <main
              className="min-h-dvh flex flex-col items-center justify-center gap-3 p-6 bg-[var(--canvas)] text-[var(--ink)]"
              role="status"
              aria-busy="true"
              aria-label="Loading sign-in"
            >
              <BrandMark size={40} />
              <p className="text-sm font-medium text-[var(--muted)] m-0">Loading…</p>
            </main>
          }
        >
          <LoginPage
            initialError="Your session expired. Sign in again to resume — your local answers and notes remain saved on this device."
            reauthMode
            onCancelReauth={() => setReauthOpen(false)}
            onSuccess={handleLoginSuccess}
          />
        </Suspense>
      </AuthContext.Provider>
    )
  }

  return (
    <AuthContext.Provider value={ctxValue}>
      {workspaceWarning && (
        <div
          role="alert"
          className="no-print bg-[var(--warning-bg)] text-[var(--ink)] border-b border-[var(--warning)]/40 px-4 py-2 text-xs text-center"
        >
          {workspaceWarning}
        </div>
      )}
      {sessionExpired && (
        <div
          role="alert"
          className="no-print bg-[var(--warning-bg)] text-[var(--ink)] border-b border-[var(--warning)]/45 px-4 py-2.5 flex flex-wrap items-center justify-center gap-3 text-sm"
        >
          <span>
            Your sign-in session expired. Your current answers and notes remain saved locally on this device.
          </span>
          <button
            type="button"
            onClick={() => setReauthOpen(true)}
            className="min-h-[36px] px-3 py-1 rounded-lg font-semibold bg-[var(--action)] text-[var(--on-action)] border-0 cursor-pointer hover:opacity-90"
          >
            Sign in again
          </button>
        </div>
      )}
      {children}
    </AuthContext.Provider>
  )
}
