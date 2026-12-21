import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigationType, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRight, LayoutGrid, List, Search } from 'lucide-react'
import type { Difficulty, Section, TopicEntry } from '../domain/models.ts'
import { db } from '../store/db.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import { computeAllTimeProgress } from '../features/analytics/aggregate.ts'
import { TopicCard, type MatchedSubtopicInfo } from '../features/topics/TopicCard.tsx'
import { Banner, EmptyState, SkeletonCard } from '../components/Status.tsx'
import { Button } from '../components/Button.tsx'
import { getTopicVisual } from '../utils/topicIcons.ts'

const TOPICS_STORAGE_KEY = 'ccpp_topics_ui_v1'

interface SavedTopicsUI {
  search: string
  view: 'grid' | 'list'
  scrollY: number
}

function readSavedTopicsUI(): SavedTopicsUI | null {
  try {
    const raw = sessionStorage.getItem(TOPICS_STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as SavedTopicsUI
  } catch {
    return null
  }
}

function saveTopicsUI(next: SavedTopicsUI) {
  try {
    sessionStorage.setItem(TOPICS_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage quota errors
  }
}

function topicCapacity(topic: TopicEntry, levelFilter: Difficulty | 'all' = 'all'): number {
  return topic.files
    .filter(f => levelFilter === 'all' || f.difficulty === levelFilter)
    .reduce((sum, f) => sum + f.count, 0)
}

function collectMatchedSubtopics(topic: TopicEntry, q: string, levelFilter: Difficulty | 'all' = 'all'): MatchedSubtopicInfo[] {
  if (!q) return []
  const map = new Map<string, MatchedSubtopicInfo>()
  for (const f of topic.files) {
    if (levelFilter !== 'all' && f.difficulty !== levelFilter) continue
    for (const [label, count] of f.subtopics) {
      if (!label.toLowerCase().includes(q)) continue
      let entry = map.get(label)
      if (!entry) {
        entry = { label, totalCount: 0, byDifficulty: {} }
        map.set(label, entry)
      }
      entry.totalCount += count
      entry.byDifficulty[f.difficulty] = (entry.byDifficulty[f.difficulty] ?? 0) + count
    }
  }
  return Array.from(map.values()).sort((a, b) => b.totalCount - a.totalCount || a.label.localeCompare(b.label))
}

export default function Topics() {
  const [params, setParams] = useSearchParams()
  const navType = useNavigationType()
  const { manifest, loading, error, retry } = useCatalog()
  const attempts = useLiveQuery(() => db.attempts.toArray(), [], [])
  const restoredRef = useRef(false)
  const savedOnce = useMemo(() => readSavedTopicsUI(), [])

  const [view, setView] = useState<'grid' | 'list'>(() => savedOnce?.view ?? 'grid')

  // Only restore saved search/scroll on browser Back/Forward (POP) so clean /topics navigation stays clean
  useEffect(() => {
    if (restoredRef.current) return
    if (navType === 'POP' && !params.toString() && savedOnce?.search) {
      setParams(new URLSearchParams(savedOnce.search), { replace: true })
    }
  }, [navType, params, savedOnce, setParams])

  useEffect(() => {
    if (!manifest || restoredRef.current) return
    restoredRef.current = true
    if (navType === 'POP' && savedOnce && savedOnce.scrollY > 0) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: savedOnce.scrollY, behavior: 'auto' })
      })
    }
  }, [manifest, navType, savedOnce])

  // Throttle scroll -> sessionStorage persistence via requestAnimationFrame
  useEffect(() => {
    let rafId: number | null = null
    const persist = () => {
      rafId = null
      saveTopicsUI({
        search: params.toString(),
        view,
        scrollY: window.scrollY,
      })
    }
    const onScroll = () => {
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(persist)
    }
    persist()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (rafId !== null) window.cancelAnimationFrame(rafId)
    }
  }, [params, view])

  const sectionParam = params.get('section')
  const section: Section = sectionParam === 'reasoning' ? 'Reasoning Aptitude' : 'Quantitative Aptitude'
  const query = params.get('q') ?? ''
  const levelParam = params.get('level')
  const levelFilter: Difficulty | 'all' =
    levelParam === 'easy' || levelParam === 'medium' || levelParam === 'hard' ? levelParam : 'all'
  const statusFilter = params.get('status') ?? 'all'
  const sort = params.get('sort') ?? 'source'

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (!value || value === 'all' || value === 'source') next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  const progress = useMemo(
    () => (manifest ? computeAllTimeProgress(attempts, manifest) : null),
    [manifest, attempts],
  )

  const getTopicScopedStats = (topic: TopicEntry) => {
    const tp = progress?.byTopic.get(topic.key)
    const cap = topicCapacity(topic, levelFilter)
    if (levelFilter !== 'all') {
      const band = tp?.byDifficulty[levelFilter]
      const n = band?.n ?? 0
      const c = band?.c ?? 0
      const acc = n > 0 ? c / n : -1
      const mastery = n > 0 ? (100 * c) / n : 0
      const mastered = n >= 20 && mastery >= 80
      return { cap, n, c, remaining: Math.max(0, cap - n), acc, mastery, mastered, last: tp?.lastAnsweredAt ?? 0 }
    }
    const n = tp ? tp.byDifficulty.easy.n + tp.byDifficulty.medium.n + tp.byDifficulty.hard.n : 0
    const c = tp ? tp.byDifficulty.easy.c + tp.byDifficulty.medium.c + tp.byDifficulty.hard.c : 0
    const mastered = tp
      ? tp.mastery >= 80 && tp.byDifficulty.easy.n >= 20 && tp.byDifficulty.medium.n >= 20 && tp.byDifficulty.hard.n >= 20
      : false
    return {
      cap,
      n,
      c,
      remaining: Math.max(0, cap - n),
      acc: n > 0 ? c / n : -1,
      mastery: tp?.mastery ?? 0,
      mastered,
      last: tp?.lastAnsweredAt ?? 0,
    }
  }

  const quantCount = useMemo(
    () =>
      manifest?.topics.filter(t => t.section === 'Quantitative Aptitude' && topicCapacity(t, levelFilter) > 0).length ?? 0,
    [manifest, levelFilter],
  )
  const reasonCount = useMemo(
    () =>
      manifest?.topics.filter(t => t.section === 'Reasoning Aptitude' && topicCapacity(t, levelFilter) > 0).length ?? 0,
    [manifest, levelFilter],
  )

  const continueLearning = useMemo(() => {
    if (!manifest || !progress) return []
    return manifest.topics
      .filter(t => (progress.byTopic.get(t.key)?.lastAnsweredAt ?? 0) > 0 && topicCapacity(t, levelFilter) > 0)
      .sort((a, b) => (progress.byTopic.get(b.key)?.lastAnsweredAt ?? 0) - (progress.byTopic.get(a.key)?.lastAnsweredAt ?? 0))
      .slice(0, 3)
  }, [manifest, progress, levelFilter])

  // Check if search finds matches in the OTHER section so students never hit a dead end
  const otherSectionHits = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!manifest || !q) return 0
    return manifest.topics.filter(t => {
      if (t.section === section) return false
      if (levelFilter !== 'all' && topicCapacity(t, levelFilter) === 0) return false
      if (t.topic.toLowerCase().includes(q) || t.folder.toLowerCase().includes(q)) return true
      return collectMatchedSubtopics(t, q, levelFilter).length > 0
    }).length
  }, [manifest, section, query, levelFilter])

  const filteredTopics = useMemo(() => {
    if (!manifest) return []
    const q = query.trim().toLowerCase()
    const matched = manifest.topics
      .filter(t => t.section === section)
      .map(t => {
        const stats = getTopicScopedStats(t)
        const nameMatch = !q || t.topic.toLowerCase().includes(q) || t.folder.toLowerCase().includes(q)
        const matchedSubtopics = q ? collectMatchedSubtopics(t, q, levelFilter) : []
        return { topic: t, stats, nameMatch, matchedSubtopics }
      })
      .filter(({ stats, nameMatch, matchedSubtopics }) => {
        if (levelFilter !== 'all' && stats.cap === 0) return false
        if (q && !nameMatch && matchedSubtopics.length === 0) return false
        if (statusFilter === 'unstarted' && stats.n > 0) return false
        if (statusFilter === 'progress' && (stats.n === 0 || stats.mastered)) return false
        if (statusFilter === 'mastered' && !stats.mastered) return false
        return true
      })

    if (sort === 'mastery') return matched.slice().sort((a, b) => b.stats.mastery - a.stats.mastery)
    if (sort === 'weakest') return matched.slice().sort((a, b) => (a.stats.n === 0 ? 999 : a.stats.mastery) - (b.stats.n === 0 ? 999 : b.stats.mastery))
    if (sort === 'accuracy') return matched.slice().sort((a, b) => b.stats.acc - a.stats.acc)
    if (sort === 'alpha') return matched.slice().sort((a, b) => a.topic.topic.localeCompare(b.topic.topic))
    if (sort === 'remaining') return matched.slice().sort((a, b) => b.stats.remaining - a.stats.remaining)
    if (sort === 'recent') return matched.slice().sort((a, b) => b.stats.last - a.stats.last)
    return matched
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, section, query, levelFilter, statusFilter, sort, progress])

  const clearAllFilters = () => {
    const next = new URLSearchParams()
    if (section === 'Reasoning Aptitude') next.set('section', 'reasoning')
    setParams(next, { replace: true })
  }

  const onTabKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      updateParam('section', section === 'Quantitative Aptitude' ? 'reasoning' : 'quant')
    }
  }
  const activeTabId = section === 'Quantitative Aptitude' ? 'topics-tab-quant' : 'topics-tab-reasoning'

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--ink)] tracking-tight m-0">
            Topics
          </h1>
          <p className="text-[14px] text-[var(--muted)] mt-1 m-0">
            {manifest ? `${manifest.topics.length} topics · ${manifest.total.toLocaleString()} questions` : 'Loading topics…'}
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-[var(--line)] bg-[var(--surface)] p-1 gap-1" role="group" aria-label="Layout view">
          <button
            type="button"
            aria-pressed={view === 'grid'}
            aria-label="Grid view"
            onClick={() => setView('grid')}
            className={`px-3 min-h-[44px] rounded-lg inline-flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer ${
              view === 'grid' ? 'bg-[var(--action-soft)] text-[var(--action)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <LayoutGrid size={15} aria-hidden="true" /> Grid
          </button>
          <button
            type="button"
            aria-pressed={view === 'list'}
            aria-label="Compact list view"
            onClick={() => setView('list')}
            className={`px-3 min-h-[44px] rounded-lg inline-flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer ${
              view === 'list' ? 'bg-[var(--action-soft)] text-[var(--action)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <List size={15} aria-hidden="true" /> List
          </button>
        </div>
      </div>

      {error && !manifest && (
        <Banner tone="danger" title="Could not load topics" action={<Button size="sm" onClick={retry}>Retry</Button>}>
          {error}
        </Banner>
      )}

      {/* Continue Learning Strip */}
      {continueLearning.length > 0 && !query && (
        <section className="space-y-2.5 pb-4 border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--muted)] m-0">
            Continue learning
          </h2>
          <div className="divide-y divide-[var(--line)] sm:divide-y-0 sm:grid sm:grid-cols-3 sm:gap-3">
            {continueLearning.map(t => {
              const v = getTopicVisual(t.topic, t.section)
              const Icon = v.icon
              const st = getTopicScopedStats(t)
              const href = `/topics/${t.key}${levelFilter !== 'all' ? `?level=${levelFilter}` : ''}`
              return (
                <Link
                  key={t.key}
                  to={href}
                  onClick={() => saveTopicsUI({ search: params.toString(), view, scrollY: window.scrollY })}
                  className="py-3 min-h-[48px] sm:p-3.5 sm:surface-card sm:card-interactive sm:card-lift flex items-center justify-between gap-3 no-underline hover:text-[var(--action)] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                      style={{ backgroundColor: v.bg, color: v.tint }}
                    >
                      <Icon size={17} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold text-[var(--ink)] leading-snug">{t.topic}</div>
                      <div className="text-[13px] text-[var(--muted)] tabular-nums mt-0.5">
                        {st.n} of {st.cap} solved{levelFilter !== 'all' ? ` · ${levelFilter}` : ''}
                      </div>
                    </div>
                  </div>
                  <ArrowRight size={16} className="text-[var(--muted)] shrink-0" aria-hidden="true" />
                </Link>
              )
            })}
          </div>
        </section>
      )}

      {/* Search + Section Switcher */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-lg">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={e => updateParam('q', e.target.value)}
              placeholder="Search topics or subtopics…"
              aria-label="Search topics or subtopics"
              className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[14px] text-[var(--ink)]"
            />
          </div>

          <div
            className="inline-flex rounded-xl border border-[var(--line)] bg-[var(--surface)] p-1 gap-1 w-full sm:w-auto"
            role="tablist"
            aria-label="Aptitude sections"
          >
            <button
              id="topics-tab-quant"
              type="button"
              role="tab"
              aria-selected={section === 'Quantitative Aptitude'}
              aria-controls="topics-results-panel"
              tabIndex={section === 'Quantitative Aptitude' ? 0 : -1}
              onClick={() => updateParam('section', 'quant')}
              onKeyDown={onTabKeyDown}
              className={`flex-1 sm:flex-none min-h-[44px] px-3.5 rounded-lg text-[13px] font-semibold cursor-pointer transition-colors ${
                section === 'Quantitative Aptitude'
                  ? 'bg-[var(--action)] text-[var(--on-action)]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Quantitative ({quantCount})
            </button>
            <button
              id="topics-tab-reasoning"
              type="button"
              role="tab"
              aria-selected={section === 'Reasoning Aptitude'}
              aria-controls="topics-results-panel"
              tabIndex={section === 'Reasoning Aptitude' ? 0 : -1}
              onClick={() => updateParam('section', 'reasoning')}
              onKeyDown={onTabKeyDown}
              className={`flex-1 sm:flex-none min-h-[44px] px-3.5 rounded-lg text-[13px] font-semibold cursor-pointer transition-colors ${
                section === 'Reasoning Aptitude'
                  ? 'bg-[var(--action)] text-[var(--on-action)]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Reasoning ({reasonCount})
            </button>
          </div>
        </div>

        {/* Filters Row */}
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 text-[13px]">
          <select
            aria-label="Filter difficulty"
            value={levelFilter}
            onChange={e => updateParam('level', e.target.value)}
            className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
          >
            <option value="all">All levels</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>

          <select
            aria-label="Filter by progress status"
            value={statusFilter}
            onChange={e => updateParam('status', e.target.value)}
            className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
          >
            <option value="all">All progress</option>
            <option value="unstarted">Not started</option>
            <option value="progress">In progress</option>
            <option value="mastered">Mastered</option>
          </select>

          <select
            aria-label="Sort topics"
            value={sort}
            onChange={e => updateParam('sort', e.target.value)}
            className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
          >
            <option value="source">Order: Default</option>
            <option value="weakest">Order: Weakest first</option>
            <option value="mastery">Order: Highest mastery</option>
            <option value="accuracy">Order: Accuracy</option>
            <option value="remaining">Order: Most remaining</option>
            <option value="alpha">Order: A–Z</option>
            <option value="recent">Order: Recently practiced</option>
          </select>

          {(query || levelFilter !== 'all' || statusFilter !== 'all' || sort !== 'source') && (
            <Button size="sm" variant="ghost" onClick={clearAllFilters} className="min-h-[44px] justify-center sm:justify-start">
              Clear filters
            </Button>
          )}
        </div>

        {otherSectionHits > 0 && (
          <Banner tone="info">
            Found <strong>{otherSectionHits}</strong> matching {otherSectionHits === 1 ? 'topic' : 'topics'} in{' '}
            <button
              type="button"
              onClick={() => updateParam('section', section === 'Quantitative Aptitude' ? 'reasoning' : 'quant')}
              className="font-semibold text-[var(--action)] underline cursor-pointer bg-transparent border-0 p-0 min-h-[36px]"
            >
              {section === 'Quantitative Aptitude' ? 'Reasoning Aptitude' : 'Quantitative Aptitude'}
            </button>
            .
          </Banner>
        )}
      </div>

      {/* Topic Grid or List */}
      <div id="topics-results-panel" role="tabpanel" aria-labelledby={activeTabId}>
        {loading && !manifest ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonCard key={i} lines={3} />
            ))}
          </div>
        ) : filteredTopics.length === 0 ? (
          <EmptyState
            title="No matching topics"
            description={`No topics in ${section} matched your filters.`}
            action={<Button onClick={clearAllFilters}>Clear filters</Button>}
          />
        ) : view === 'list' ? (
          <div className="surface-card divide-y divide-[var(--line)] px-4 sm:px-5">
            {filteredTopics.map(({ topic, matchedSubtopics }) => (
              <TopicCard
                key={topic.key}
                topic={topic}
                progress={progress?.byTopic.get(topic.key)}
                levelFilter={levelFilter}
                searchQuery={query}
                matchedSubtopics={matchedSubtopics}
                view="list"
                onOpen={() => saveTopicsUI({ search: params.toString(), view, scrollY: window.scrollY })}
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTopics.map(({ topic, matchedSubtopics }) => (
              <TopicCard
                key={topic.key}
                topic={topic}
                progress={progress?.byTopic.get(topic.key)}
                levelFilter={levelFilter}
                searchQuery={query}
                matchedSubtopics={matchedSubtopics}
                view="grid"
                onOpen={() => saveTopicsUI({ search: params.toString(), view, scrollY: window.scrollY })}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
