import { useEffect, useState } from 'react'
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
import { db } from '../store/db.ts'
import { DEFAULT_SETTINGS, saveSettings } from '../store/preferences.ts'
import { DEFAULT_PROFILE, getInitials, saveProfile } from '../store/profile.ts'
import type { UserSettings } from '../domain/models.ts'
import { BrandMark } from '../components/BrandMark.tsx'
import { CommandPalette } from '../components/CommandPalette.tsx'
import { useAuth } from './auth.tsx'
import { formatRelativeDay } from '../utils/dates.ts'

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
  const location = useLocation()
  const auth = useAuth()
  const settings = useLiveQuery(() => db.settings.get('settings'), [], DEFAULT_SETTINGS)
  const profile = useLiveQuery(() => db.profile.get('profile'), [], DEFAULT_PROFILE)
  const dueCount = useLiveQuery(async () => {
    const now = Date.now()
    const rows = await db.queue.toArray()
    return rows.filter(r => now >= r.dueAt).length
  }, [], 0)

  // Global Ctrl+K / Cmd+K quick search (AppShell is never mounted on /exam/* or /practice/*)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(o => !o)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const currentTheme = settings?.theme ?? 'system'
  const collapsed = profile?.sidebarCollapsed ?? false
  const studentName = profile?.name?.trim() || auth?.user.name || 'Student'
  const initials = getInitials(studentName)

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(currentTheme)
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length]!
    saveSettings({ theme: next }).catch(() => {})
  }

  const toggleSidebar = () => {
    saveProfile({ sidebarCollapsed: !collapsed }).catch(() => {})
  }

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row text-[var(--ink)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop Collapsible Navigation Rail */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:shrink-0 border-r border-[var(--line)] bg-[var(--surface)] sticky top-0 h-dvh no-print transition-[width] duration-200 ease-out ${
          collapsed ? 'lg:w-[74px]' : 'lg:w-[236px]'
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
            onClick={() => setPaletteOpen(true)}
            aria-label={collapsed ? 'Quick search' : undefined}
            title="Quick search (Ctrl+K)"
            className={`w-full min-h-[40px] ${collapsed ? 'px-0 justify-center' : 'px-3 justify-between'} rounded-xl border border-[var(--line)] bg-[var(--surface-alt)]/70 hover:border-[var(--line-strong)] text-[13px] font-medium text-[var(--muted)] hover:text-[var(--ink)] flex items-center cursor-pointer transition-colors`}
          >
            <span className="flex items-center gap-2">
              <Search size={15} aria-hidden="true" />
              {!collapsed && <span>Quick search…</span>}
            </span>
            {!collapsed && <kbd className="kbd-pill text-[11px]">Ctrl+K</kbd>}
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
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    title={collapsed ? item.label : undefined}
                    aria-label={collapsed ? item.label : undefined}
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
                      <span className="px-2 py-0.5 rounded-full text-[12px] font-bold tabular-nums bg-[var(--danger)] text-white">
                        {dueCount > 99 ? '99+' : dueCount}
                      </span>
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
            className={`w-full min-h-[44px] ${collapsed ? 'px-0 justify-center' : 'px-3 justify-between'} rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] hover:border-[var(--line-strong)] text-[13px] font-semibold text-[var(--ink)] flex items-center cursor-pointer`}
          >
            <span className="flex items-center gap-2">
              <ThemeIcon theme={currentTheme} />
              {!collapsed && <span>{themeLabel(currentTheme)}</span>}
            </span>
            {!collapsed && <span className="text-[12px] font-medium text-[var(--muted)]">Switch<span className="sr-only"> theme</span></span>}
          </button>

          <NavLink
            to="/settings"
            title={collapsed ? `${studentName} · Profile & backups` : undefined}
            className={`flex items-center ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'} py-2 min-h-[44px] rounded-xl hover:bg-[var(--surface-alt)] transition-colors no-underline`}
          >
            <span
              className="w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 text-white bg-[var(--action)]"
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
      <header className="lg:hidden sticky top-0 z-30 border-b border-[var(--line)] glass-bar no-print">
        <div className="px-4 h-14 flex items-center justify-between gap-2">
          <NavLink to="/" className="flex items-center gap-2.5 text-[var(--ink)] no-underline">
            <BrandMark size={28} />
            <span className="font-display font-bold text-[15px] tracking-tight">CCPP Studio</span>
          </NavLink>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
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
                className="w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-bold text-white bg-[var(--action)]"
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
              {mobileMenu ? <X size={21} /> : <Menu size={21} />}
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
                    <Icon size={17} aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {showDue && (
                    <span className="px-1.5 py-0.5 rounded-full text-[12px] font-bold bg-[var(--danger)] text-white tabular-nums">
                      {dueCount}
                    </span>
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
        <div
          key={location.pathname}
          className="page-enter max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8"
        >
          <Outlet />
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
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-xl text-[12px] font-medium transition-colors no-underline ${
                    isActive ? 'text-[var(--action)] font-semibold' : 'text-[var(--muted)]'
                  }`
                }
              >
                <span className="relative">
                  <Icon size={19} aria-hidden="true" />
                  {showDue && (
                    <span className="absolute -top-1 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--danger)] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                      {dueCount > 9 ? '9+' : dueCount}
                    </span>
                  )}
                </span>
                <span>{tab.label}</span>
              </NavLink>
            )
          })}
        </div>
      </nav>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  )
}
