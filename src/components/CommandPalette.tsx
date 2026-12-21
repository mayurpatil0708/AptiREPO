import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Home,
  Moon,
  Play,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react'
import type { Difficulty, UserSettings } from '../domain/models.ts'
import { db } from '../store/db.ts'
import { saveSettings } from '../store/preferences.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import { diffLabel } from '../utils/format.ts'
import { acquireBodyScrollLock, getVisibleFocusables } from './Dialog.tsx'

interface PaletteItem {
  id: string
  group: string
  label: string
  subtitle?: string
  icon: typeof Home
  action: () => void
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const navigate = useNavigate()
  const { manifest } = useCatalog()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const listId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const navigatingRef = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const openSession = useLiveQuery(async () => {
    if (!open) return null
    const c = await db.meta.get('control')
    if (!c || !('openId' in c) || !c.openId) return null
    const s = await db.sessions.get(c.openId)
    return s && s.status !== 'submitted' ? s : null
  }, [open])

  useEffect(() => {
    if (!open) return
    navigatingRef.current = false
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setQuery('')
    setActiveIndex(0)
    const releaseScroll = acquireBodyScrollLock()
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0)

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.isComposing || e.defaultPrevented) return
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = getVisibleFocusables(panelRef.current)
        if (focusables.length === 0) {
          e.preventDefault()
          panelRef.current.focus()
          return
        }
        const first = focusables[0]!
        const last = focusables[focusables.length - 1]!
        const active = document.activeElement
        if (active === panelRef.current || !panelRef.current.contains(active)) {
          e.preventDefault()
          ;(e.shiftKey ? last : first).focus()
        } else if (e.shiftKey && active === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && active === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown)

    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', onKeyDown)
      releaseScroll()
      if (!navigatingRef.current && returnFocusRef.current?.isConnected) {
        returnFocusRef.current.focus?.()
      }
    }
  }, [open])

  const items = useMemo<PaletteItem[]>(() => {
    if (!open) return []
    const q = query.trim().toLowerCase()
    const go = (path: string) => () => {
      navigatingRef.current = true
      onCloseRef.current()
      navigate(path)
    }
    const setTheme = (theme: UserSettings['theme']) => () => {
      saveSettings({ theme }).catch(() => {})
      onCloseRef.current()
    }

    const base: PaletteItem[] = []
    if (openSession) {
      const target =
        openSession.mode === 'mock' || openSession.mode === 'custom'
          ? `/exam/${openSession.id}`
          : `/practice/${openSession.id}`
      base.push({
        id: 'resume',
        group: 'Active',
        label: `Resume: ${openSession.label}`,
        subtitle: `Question ${openSession.cursor + 1} of ${openSession.items.length}`,
        icon: Play,
        action: go(target),
      })
    }

    const navItems: PaletteItem[] = [
      { id: 'nav-home', group: 'Navigate', label: 'Home dashboard', icon: Home, action: go('/') },
      { id: 'nav-topics', group: 'Navigate', label: 'Topics Explorer', icon: BookOpen, action: go('/topics') },
      { id: 'nav-mock', group: 'Navigate', label: 'Mock Test setup', icon: ClipboardCheck, action: go('/mock') },
      { id: 'nav-builder', group: 'Navigate', label: 'Custom Test Builder', icon: SlidersHorizontal, action: go('/builder') },
      { id: 'nav-revision', group: 'Navigate', label: 'Revision queue', icon: RotateCcw, action: go('/revision') },
      { id: 'nav-notebook', group: 'Navigate', label: 'Mistake Notebook', icon: RotateCcw, action: go('/revision?tab=notebook') },
      { id: 'nav-analytics', group: 'Navigate', label: 'Analytics & history', icon: BarChart3, action: go('/analytics') },
      { id: 'nav-report', group: 'Navigate', label: 'Printable study report', icon: BarChart3, action: go('/analytics/report') },
      { id: 'nav-settings', group: 'Navigate', label: 'Profile & Settings', icon: Settings, action: go('/settings') },
    ]

    const themeItems: PaletteItem[] = [
      { id: 'theme-light', group: 'Appearance', label: 'Switch theme: Light', icon: Sun, action: setTheme('light') },
      { id: 'theme-dark', group: 'Appearance', label: 'Switch theme: Dark', icon: Moon, action: setTheme('dark') },
      { id: 'theme-contrast', group: 'Appearance', label: 'Switch theme: High contrast', icon: Sun, action: setTheme('contrast') },
      { id: 'theme-system', group: 'Appearance', label: 'Switch theme: System', icon: Sun, action: setTheme('system') },
    ]

    const topicItems: PaletteItem[] = []
    const subtopicItems: PaletteItem[] = []
    if (manifest) {
      for (const t of manifest.topics) {
        if (!q || t.topic.toLowerCase().includes(q) || t.section.toLowerCase().includes(q)) {
          topicItems.push({
            id: `topic-${t.key}`,
            group: 'Topics',
            label: t.topic,
            subtitle: `${t.section === 'Quantitative Aptitude' ? 'Quantitative' : 'Reasoning'} · ${t.files.reduce((s, f) => s + f.count, 0)} questions`,
            icon: BookOpen,
            action: go(`/topics/${t.key}`),
          })
        }
        if (q.length >= 2) {
          const seenSub = new Map<string, { levels: Difficulty[]; total: number }>()
          for (const f of t.files) {
            for (const [sub, cnt] of f.subtopics) {
              if (!sub.toLowerCase().includes(q)) continue
              const existing = seenSub.get(sub) ?? { levels: [], total: 0 }
              if (cnt > 0 && !existing.levels.includes(f.difficulty)) existing.levels.push(f.difficulty)
              existing.total += cnt
              seenSub.set(sub, existing)
            }
          }
          for (const [sub, info] of seenSub.entries()) {
            const firstLevel = info.levels[0] ?? 'easy'
            subtopicItems.push({
              id: `sub-${t.key}-${sub}`,
              group: 'Subtopics',
              label: sub,
              subtitle: `${t.topic} · ${info.total} Q (${info.levels.map(diffLabel).join(', ')})`,
              icon: Search,
              action: go(`/topics/${t.key}?level=${firstLevel}&subtopic=${encodeURIComponent(sub)}`),
            })
          }
        }
      }
    }

    const matchText = (it: PaletteItem) =>
      !q || it.label.toLowerCase().includes(q) || (it.subtitle?.toLowerCase().includes(q) ?? false)

    return [
      ...base.filter(matchText),
      ...navItems.filter(matchText),
      ...topicItems.slice(0, q ? 12 : 6),
      ...subtopicItems.slice(0, 10),
      ...themeItems.filter(matchText),
    ]
  }, [open, query, manifest, openSession, navigate])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, open])

  useEffect(() => {
    if (!open || items.length === 0) return
    if (activeIndex >= items.length) {
      setActiveIndex(items.length - 1)
    }
  }, [open, items.length, activeIndex])

  const safeActiveIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : -1
  const activeOptionId = safeActiveIndex >= 0 ? `${listId}-opt-${safeActiveIndex}` : undefined

  useEffect(() => {
    if (!open || !activeOptionId) return
    document.getElementById(activeOptionId)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, activeOptionId])

  if (!open) return null

  const runActive = () => {
    if (safeActiveIndex < 0) return
    const it = items[safeActiveIndex]
    if (it) it.action()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/50 backdrop-blur-[2px]"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onCloseRef.current()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Quick command search"
        tabIndex={-1}
        className="sheet-enter w-full max-w-xl rounded-2xl border border-[var(--line-strong)] bg-[var(--surface)] shadow-[var(--shadow-lg)] overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 border-b border-[var(--line)]">
          <Search size={18} className="text-[var(--muted)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={activeOptionId}
            aria-label="Search topics, subtopics, pages, or themes"
            placeholder="Jump to topic, subtopic, page, or theme…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                if (items.length === 0) return
                setActiveIndex(i => Math.min(items.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                if (items.length === 0) return
                setActiveIndex(i => Math.max(0, i - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                runActive()
              }
            }}
            className="flex-1 h-14 bg-transparent border-0 text-[15px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Close command search"
            className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-alt)] cursor-pointer"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <ul
          id={listId}
          role="listbox"
          aria-label="Search results"
          className="list-none m-0 p-2 max-h-[56vh] overflow-y-auto space-y-0.5"
        >
          {items.length === 0 ? (
            <li role="presentation" className="px-3 py-8 text-center text-sm text-[var(--muted)]">
              No matching pages, topics, or subtopics.
            </li>
          ) : (
            items.flatMap((item, idx) => {
              const Icon = item.icon
              const selected = idx === safeActiveIndex
              const showGroup = idx === 0 || items[idx - 1]!.group !== item.group
              const nodes = []
              if (showGroup) {
                nodes.push(
                  <li
                    key={`grp-${item.group}`}
                    role="presentation"
                    className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]"
                  >
                    {item.group}
                  </li>,
                )
              }
              nodes.push(
                <li
                  key={item.id}
                  id={`${listId}-opt-${idx}`}
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={e => {
                    // Keep focus in combobox while activating the option
                    e.preventDefault()
                  }}
                  onClick={item.action}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-left cursor-pointer transition-colors ${
                    selected
                      ? 'bg-[var(--action-soft)] text-[var(--action)]'
                      : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-alt)]'
                  }`}
                >
                  <Icon size={16} className="shrink-0 opacity-80" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold truncate">{item.label}</div>
                    {item.subtitle && (
                      <div className="text-[12px] text-[var(--muted)] truncate">{item.subtitle}</div>
                    )}
                  </div>
                </li>,
              )
              return nodes
            })
          )}
        </ul>

        <div className="px-4 py-2 border-t border-[var(--line)] flex items-center justify-between text-[12px] text-[var(--muted)] bg-[var(--surface-alt)]/50">
          <span>Use ↑ ↓ to navigate · Enter to open · Esc to close</span>
          <span className="hidden sm:inline">Ctrl+K / ⌘K</span>
        </div>
      </div>
    </div>
  )
}
