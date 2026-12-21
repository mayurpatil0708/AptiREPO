import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Contrast,
  Home,
  LogOut,
  Menu,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react'
import { db, subscribeDbBlocked } from '../store/db.ts'
import { describeStorageError } from '../store/repository.ts'
import { useSettings } from '../hooks/useSettings.ts'
import { applyPreferencesToDOM, getSettings, saveSettings, subscribeSync } from '../store/preferences.ts'
import { DEFAULT_PROFILE, getInitials, saveProfile } from '../store/profile.ts'
import type { UserSettings } from '../domain/models.ts'
import { BrandMark } from '../components/BrandMark.tsx'
import { Banner } from '../components/Status.tsx'
import { Button } from '../components/Button.tsx'
import { useToast } from '../components/Toast.tsx'
import { useAuth } from './auth.tsx'
import { formatRelativeDay } from '../utils/dates.ts'

const CommandPalette = lazy(() =>
  import('../components/CommandPalette.tsx').then(m => ({ default: m.CommandPalette })),
)

interface NavItem {
  to: string
  label: string
  icon: typeof Home
  end: boolean
  badgeDue?: boolean
}

const NAV_GROUPS: readonly { heading: string; items: readonly NavItem[] }[] = [
  {
    heading: 'Study',
    items: [
      { to: '/', label: 'Home', icon: Home, end: true },
      { to: '/topics', label: 'Topics', icon: BookOpen, end: false },
      { to: '/revision', label: 'Revision', icon: RotateCcw, end: false, badgeDue: true },
    ],
  },
  {
    heading: 'Practice',
    items: [
      { to: '/mock', label: 'Tests', icon: ClipboardCheck, end: false },
      { to: '/builder', label: 'Test Builder', icon: SlidersHorizontal, end: false },
    ],
  },
  {
    heading: 'Progress',
    items: [
      { to: '/analytics', label: 'Analytics', icon: BarChart3, end: false },
      { to: '/settings', label: 'Settings', icon: Settings, end: false },
    ],
  },
]

const MOBILE_TABS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/topics', label: 'Topics', icon: BookOpen, end: false },
  { to: '/mock', label: 'Tests', icon: ClipboardCheck, end: false },
  { to: '/revision', label: 'Revision', icon: RotateCcw, end: false, badgeDue: true },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, end: false },
] as const

const THEME_CYCLE: UserSettings['theme'][] = ['light', 'dark', 'contrast', 'system']

function ThemeIcon({ theme }: { theme: UserSettings['theme'] }) {
  if (theme === 'dark') return <Moon size={16} aria-hidden="true" />
  if (theme === 'contrast') return <Contrast size={16} aria-hidden="true" />
  if (theme === 'system') return <Monitor size={16} aria-hidden="true" />
  return <Sun size={16} aria-hidden="true" />
}

function themeLabel(theme: UserSettings['theme']): string {
  if (theme === 'dark') return 'Dark'
  if (theme === 'contrast') return 'Contrast'
  if (theme === 'system') return 'System'
  return 'Light'
}

export function AppShell() {
  const [mobileMenu, setMobileMenu] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteMounted, setPaletteMounted] = useState(false)
  const [syncTick, setSyncTick] = useState(0)
  const [dueNowTick, setDueNowTick] = useState(() => Date.now())
  const [dbBlocked, setDbBlocked] = useState<'versionchange' | 'blocked' | null>(null)
  const [retryingAuth, setRetryingAuth] = useState(false)
  const mobileHeaderRef = useRef<HTMLElement>(null)
  const location = useLocation()
  const auth = useAuth()
  const { push } = useToast()
  const settings = useSettings()

  const profile = useLiveQuery(() => db.profile.get('profile'), [syncTick], DEFAULT_PROFILE)
  const dueCount = useLiveQuery(
    () => db.queue.where('dueAt').belowOrEqual(dueNowTick).count(),
    [dueNowTick, syncTick],
    0,
  )
  const nextDueAt = useLiveQuery(
    async () => {
      const next = await db.queue.where('dueAt').above(dueNowTick).first()
      return next?.dueAt ?? null
    },
    [dueNowTick, syncTick],
    null,
  )

  const openPalette = useCallback(() => {
    setPaletteMounted(true)
    setPaletteOpen(true)
  }, [])

  const closePalette = useCallback(() => {
    setPaletteOpen(false)
  }, [])

  // Lightweight boundary timer for exact dueAt rollover (no full queue scan or polling interval)
  useEffect(() => {
    const syncNow = () => setDueNowTick(Date.now())
    const onVis = () => {
      if (!document.hidden) syncNow()
    }
    window.addEventListener('focus', syncNow)
    document.addEventListener('visibilitychange', onVis)
    let timer: number | undefined
    if (nextDueAt !== null) {
      const delay = Math.max(500, Math.min(nextDueAt - Date.now() + 250, 2_147_483_000))
      timer = window.setTimeout(syncNow, delay)
    }
    return () => {
      window.removeEventListener('focus', syncNow)
      document.removeEventListener('visibilitychange', onVis)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [nextDueAt])

  // Cross-tab sync & newer-DB-version notifications
  useEffect(() => {
    const unsubSync = subscribeSync(ev => {
      if (ev.reason === 'settings') {
        getSettings()
          .then(s => applyPreferencesToDOM(s))
          .catch(() => {})
      }
      setDueNowTick(Date.now())
      setSyncTick(t => t + 1)
    })
    const unsubBlocked = subscribeDbBlocked(reason => {
      setDbBlocked(reason)
    })
    return () => {
      unsubSync()
      unsubBlocked()
    }
  }, [])

  // Close mobileMenu on route change
  useEffect(() => {
    setMobileMenu(false)
  }, [location.pathname, location.search])

  // Close mobileMenu on Escape and outside click
  useEffect(() => {
    if (!mobileMenu) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenu(false)
      }
    }
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const el = mobileHeaderRef.current
      if (el && e.target instanceof Node && !el.contains(e.target)) {
        setMobileMenu(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
    }
  }, [mobileMenu])

  // Global Ctrl+K / Cmd+K quick search (respects shortcuts setting and IME/modifiers)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!settings.shortcuts || e.shiftKey || e.altKey || e.isComposing) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteMounted(true)
        setPaletteOpen(o => !o)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [settings.shortcuts])

  const currentTheme = settings.theme
  const collapsed = profile?.sidebarCollapsed ?? false
  const studentName = profile?.name?.trim() || auth?.user.name || 'Student'
  const initials = getInitials(studentName)
  const routeSegmentKey = location.pathname.split('/')[1] || 'home'

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(currentTheme)
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length]!
    saveSettings({ theme: next }).catch(err => {
      push({
        tone: 'danger',
        title: 'Could not save theme',
        description: describeStorageError(err),
      })
    })
  }

  const toggleSidebar = () => {
    saveProfile({ sidebarCollapsed: !collapsed }).catch(err => {
      push({
        tone: 'danger',
        title: 'Could not update layout preference',
        description: describeStorageError(err),
      })
    })
  }

  const handleRecheckSession = async () => {
    if (!auth || retryingAuth) return
    setRetryingAuth(true)
    try {
      await auth.recheckSession()
    } catch (err) {
      push({
        tone: 'danger',
        title: 'Could not verify session',
        description: describeStorageError(err),
      })
    } finally {
      setRetryingAuth(false)
    }
  }

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row text-[var(--ink)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop Collapsible Navigation Rail */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:shrink-0 border-r border-[var(--line)] bg-[var(--surface)] sticky top-0 h-dvh no-print transition-[width] duration-200 ease-out ${
          collapsed ? 'lg:w-[74px]' : 'lg:w-[238px]'
        }`}
      >
        <div className={`px-3.5 py-4 border-b border-[var(--line)] flex items-center ${collapsed ? 'justify-center' : 'justify-between gap-2'}`}>
          <NavLink
            to="/"
            className="flex items-center gap-2.5 min-w-0 no-underline"
            title={collapsed ? 'CCPP Aptitude Studio' : undefined}
          >
            <BrandMark size={32} className="shrink-0" />
            {!collapsed && (
              <div className="min-w-0">
                <div className="font-display text-sm font-bold leading-tight text-[var(--ink)]">
                  CCPP Studio
                </div>
                <div className="text-[12px] font-medium text-[var(--muted)] mt-0.5">
                  Aptitude Prep
                </div>
              </div>
            )}
          </NavLink>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="p-2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-alt)] cursor-pointer transition-colors"
            >
              <PanelLeftClose size={17} aria-hidden="true" />
            </button>
          )}
        </div>

        <nav aria-label="Main navigation" className="px-2.5 py-4 space-y-5 flex-1 overflow-y-auto">
          <button
            type="button"
            onClick={openPalette}
            aria-label={collapsed ? 'Quick search' : undefined}
            title={settings.shortcuts ? 'Quick search (Ctrl+K)' : 'Quick search'}
            className={`w-full min-h-[40px] ${collapsed ? 'px-0 justify-center' : 'px-3 justify-between'} rounded-xl border border-[var(--line)] bg-[var(--surface-alt)]/70 hover:border-[var(--line-strong)] text-[13px] font-medium text-[var(--muted)] hover:text-[var(--ink)] flex items-center cursor-pointer transition-colors`}
          >
            <span className="flex items-center gap-2">
              <Search size={15} aria-hidden="true" />
              {!collapsed && <span>Quick search…</span>}
            </span>
            {!collapsed && settings.shortcuts && <kbd className="kbd-pill text-[11px]">Ctrl+K</kbd>}
          </button>

          {NAV_GROUPS.map(group => (
            <div key={group.heading} className="space-y-1">
              {!collapsed && (
                <div className="px-3 pb-1 text-[12px] font-semibold text-[var(--muted)]">
                  {group.heading}
                </div>
              )}
              {group.items.map(item => {
                const Icon = item.icon
                const showDue = item.badgeDue && dueCount > 0
                const dueLabel = showDue ? `${dueCount} ${dueCount === 1 ? 'item' : 'items'} due` : undefined
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    title={collapsed ? (dueLabel ? `${item.label} (${dueLabel})` : item.label) : undefined}
                    aria-label={collapsed ? (dueLabel ? `${item.label}, ${dueLabel}` : item.label) : undefined}
                    className={({ isActive }) =>
                      `group relative flex items-center ${
                        collapsed ? 'justify-center px-0' : 'justify-between px-3'
                      } gap-2.5 py-2.5 min-h-[44px] rounded-xl text-[14px] font-medium transition-colors no-underline ${
                        isActive
                          ? 'bg-[var(--action-soft)] text-[var(--action)] font-semibold'
                          : 'text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]'
                      }`
                    }
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon size={18} aria-hidden="true" className="shrink-0" />
                      {!collapsed && <span>{item.label}</span>}
                    </span>
                    {showDue && !collapsed && (
                      <>
                        <span
                          className="px-2 py-0.5 rounded-full text-[12px] font-bold tabular-nums bg-[var(--danger)] text-[var(--on-danger)]"
                          aria-hidden="true"
                        >
                          {dueCount > 99 ? '99+' : dueCount}
                        </span>
                        <span className="sr-only">, {dueLabel}</span>
                      </>
                    )}
                    {showDue && collapsed && (
                      <span
                        className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-[var(--danger)]"
                        aria-hidden="true"
                      />
                    )}
                  </NavLink>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[var(--line)] space-y-2">
          {collapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="w-full btn-touch rounded-xl text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-alt)] flex items-center justify-center cursor-pointer"
            >
              <PanelLeftOpen size={18} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={cycleTheme}
            aria-label={collapsed ? `Switch theme (current: ${themeLabel(currentTheme)})` : undefined}
            title={`Theme: ${themeLabel(currentTheme)} (click to switch)`}
            className={`w-full min-h-[44px] ${collapsed ? 'px-0 justify-center' : 'px-3 justify-between'} rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] hover:border-[var(--line-strong)] text-[13px] font-semibold text-[var(--ink)] flex items-center cursor-pointer transition-colors`}
          >
            <span className="flex items-center gap-2">
              <ThemeIcon theme={currentTheme} />
              {!collapsed && <span>{themeLabel(currentTheme)}</span>}
            </span>
            {!collapsed && (
              <span className="text-[12px] font-medium text-[var(--muted)]">
                Switch<span className="sr-only"> theme</span>
              </span>
            )}
          </button>

          <NavLink
            to="/settings"
            title={collapsed ? `${studentName} · Profile & backups` : undefined}
            className={`flex items-center ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'} py-2 min-h-[44px] rounded-xl hover:bg-[var(--surface-alt)] transition-colors no-underline`}
          >
            <span
              className="w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 text-[var(--on-action)] bg-[var(--action)]"
              aria-hidden="true"
            >
              {initials}
            </span>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[var(--ink)] truncate">{studentName}</div>
                <div className="text-[12px] text-[var(--muted)] truncate">
                  {profile?.lastBackupAt
                    ? `Backup ${formatRelativeDay(profile.lastBackupAt)}`
                    : 'Saved on device'}
                </div>
              </div>
            )}
          </NavLink>

          {auth && (
            <button
              type="button"
              onClick={() => auth.logout()}
              aria-label={collapsed ? 'Sign out' : undefined}
              title="Sign out"
              className={`w-full min-h-[40px] ${collapsed ? 'px-0 justify-center' : 'px-3 justify-start gap-2.5'} rounded-xl border border-[var(--line)] bg-transparent hover:bg-[var(--danger-bg)] hover:border-[var(--danger)]/40 hover:text-[var(--danger)] text-[13px] font-semibold text-[var(--muted)] flex items-center cursor-pointer transition-colors`}
            >
              <LogOut size={16} aria-hidden="true" />
              {!collapsed && <span>Sign out</span>}
            </button>
          )}
        </div>
      </aside>

      {/* Mobile / Tablet Sticky Header */}
      <header ref={mobileHeaderRef} className="lg:hidden sticky top-0 z-30 border-b border-[var(--line)] glass-bar no-print">
        <div className="px-3 sm:px-4 min-h-14 py-1 flex items-center justify-between gap-2">
          <NavLink to="/" className="flex items-center gap-2 text-[var(--ink)] no-underline min-w-0">
            <BrandMark size={28} className="shrink-0" />
            <span className="font-display font-bold text-[15px] tracking-tight truncate">CCPP Studio</span>
          </NavLink>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={openPalette}
              aria-label="Quick search"
              className="btn-touch inline-flex items-center justify-center rounded-xl hover:bg-[var(--surface-alt)] text-[var(--ink)] cursor-pointer"
            >
              <Search size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={cycleTheme}
              aria-label={`Switch theme (current: ${themeLabel(currentTheme)})`}
              className="btn-touch inline-flex items-center justify-center rounded-xl hover:bg-[var(--surface-alt)] text-[var(--ink)] cursor-pointer"
            >
              <ThemeIcon theme={currentTheme} />
            </button>
            <NavLink
              to="/settings"
              aria-label="Profile and settings"
              className="btn-touch inline-flex items-center justify-center rounded-xl hover:bg-[var(--surface-alt)]"
            >
              <span
                className="w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-bold text-[var(--on-action)] bg-[var(--action)]"
                aria-hidden="true"
              >
                {initials}
              </span>
            </NavLink>
            <button
              type="button"
              onClick={() => setMobileMenu(o => !o)}
              aria-expanded={mobileMenu}
              aria-label="Toggle navigation menu"
              className="btn-touch inline-flex items-center justify-center rounded-xl hover:bg-[var(--surface-alt)] text-[var(--ink)] cursor-pointer"
            >
              {mobileMenu ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {mobileMenu && (
          <nav
            aria-label="Mobile navigation"
            className="sheet-enter px-3 pb-3 grid grid-cols-2 gap-1.5 border-t border-[var(--line)] pt-2.5 bg-[var(--surface)] shadow-[var(--shadow-md)]"
          >
            {NAV_GROUPS.flatMap(g => g.items).map(item => {
              const Icon = item.icon
              const showDue = item.badgeDue && dueCount > 0
              const dueLabel = showDue ? `${dueCount} ${dueCount === 1 ? 'item' : 'items'} due` : undefined
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileMenu(false)}
                  className={({ isActive }) =>
                    `flex items-center justify-between gap-2 px-3 py-2.5 min-h-[44px] rounded-xl text-[14px] font-medium no-underline ${
                      isActive
                        ? 'bg-[var(--action-soft)] text-[var(--action)] font-semibold'
                        : 'text-[var(--ink)] hover:bg-[var(--surface-alt)]'
                    }`
                  }
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon size={17} aria-hidden="true" className="shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {showDue && (
                    <>
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[12px] font-bold bg-[var(--danger)] text-[var(--on-danger)] tabular-nums shrink-0"
                        aria-hidden="true"
                      >
                        {dueCount > 99 ? '99+' : dueCount}
                      </span>
                      <span className="sr-only">, {dueLabel}</span>
                    </>
                  )}
                </NavLink>
              )
            })}
            {auth && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenu(false)
                  auth.logout()
                }}
                className="col-span-2 flex items-center justify-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--line)] text-[14px] font-semibold text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer bg-transparent"
              >
                <LogOut size={17} aria-hidden="true" />
                <span>Sign out ({auth.user.name})</span>
              </button>
            )}
          </nav>
        )}
      </header>

      <main id="main-content" className="flex-1 min-w-0 pb-24 lg:pb-0">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5">
          {dbBlocked && (
            <div className="no-print">
              <Banner
                tone="warning"
                title={dbBlocked === 'versionchange' ? 'App update ready in another tab' : 'Database upgrade waiting'}
                action={
                  <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
                    Reload page
                  </Button>
                }
              >
                A newer version of CCPP Aptitude Studio was opened in another tab. Reload when convenient to stay in sync.
              </Banner>
            </div>
          )}

          {auth?.sessionExpired && (
            <div className="no-print">
              <Banner
                tone="warning"
                title="Session expired"
                action={
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" loading={retryingAuth} onClick={handleRecheckSession}>
                      Retry
                    </Button>
                    <Button size="sm" variant="primary" onClick={() => auth.logout()}>
                      Sign in again
                    </Button>
                  </div>
                }
              >
                Your sign-in session expired, but your local answers and notes stay safe on this device.
              </Banner>
            </div>
          )}

          <div key={routeSegmentKey} className="page-enter">
            <Outlet />
          </div>
        </div>
      </main>

      {/* Solid Mobile Bottom Tab Bar */}
      <nav
        aria-label="Quick mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--line)] bg-[var(--surface)] mobile-bottom-nav no-print"
      >
        <div className="grid grid-cols-5 px-1 pt-1">
          {MOBILE_TABS.map(tab => {
            const Icon = tab.icon
            const showDue = 'badgeDue' in tab && tab.badgeDue && dueCount > 0
            const dueLabel = showDue ? `${dueCount} ${dueCount === 1 ? 'item' : 'items'} due` : undefined
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] px-1 rounded-xl text-[12px] font-medium transition-colors no-underline ${
                    isActive ? 'text-[var(--action)] font-semibold' : 'text-[var(--muted)]'
                  }`
                }
              >
                <span className="relative">
                  <Icon size={19} aria-hidden="true" />
                  {showDue && (
                    <span
                      className="absolute -top-1 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--danger)] text-[var(--on-danger)] text-[11px] font-bold flex items-center justify-center tabular-nums"
                      aria-hidden="true"
                    >
                      {dueCount > 9 ? '9+' : dueCount}
                    </span>
                  )}
                </span>
                <span className="truncate max-w-full">{tab.label}</span>
                {showDue && <span className="sr-only">, {dueLabel}</span>}
              </NavLink>
            )
          })}
        </div>
      </nav>

      {paletteMounted && (
        <Suspense fallback={null}>
          <CommandPalette open={paletteOpen} onClose={closePalette} />
        </Suspense>
      )}
    </div>
  )
}
