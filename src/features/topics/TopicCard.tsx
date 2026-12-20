import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import type { Difficulty, TopicEntry, TopicProgress } from '../../domain/models.ts'
import { getTopicVisual } from '../../utils/topicIcons.ts'
import { diffLabel, formatScore } from '../../utils/format.ts'

export interface MatchedSubtopicInfo {
  label: string
  totalCount: number
  byDifficulty: Partial<Record<Difficulty, number>>
}

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim()
  if (!q) return text
  const idx = text.toLowerCase().indexOf(q.toLowerCase())
  if (idx === -1) return text
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-[var(--action-soft)] text-[var(--action)] rounded px-0.5 font-semibold">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  )
}

function buildTopicHref(
  topicKey: string,
  levelFilter: Difficulty | 'all',
  sub?: MatchedSubtopicInfo | null,
): string {
  const sp = new URLSearchParams()
  if (sub) {
    // Prefer levelFilter if it actually has questions for this subtopic; otherwise auto-pick first available level!
    const availLevels = (['easy', 'medium', 'hard'] as Difficulty[]).filter(
      lv => (sub.byDifficulty[lv] ?? 0) > 0,
    )
    if (levelFilter !== 'all' && availLevels.includes(levelFilter)) {
      sp.set('level', levelFilter)
    } else if (availLevels.length > 0) {
      sp.set('level', availLevels[0]!)
    }
    sp.set('subtopic', sub.label)
  } else if (levelFilter !== 'all') {
    sp.set('level', levelFilter)
  }
  const qs = sp.toString()
  return `/topics/${topicKey}${qs ? `?${qs}` : ''}`
}

export function TopicCard({
  topic,
  progress,
  levelFilter,
  searchQuery = '',
  matchedSubtopics = [],
  view = 'grid',
  onOpen,
}: {
  topic: TopicEntry
  progress: TopicProgress | undefined
  levelFilter: Difficulty | 'all'
  searchQuery?: string
  matchedSubtopics?: MatchedSubtopicInfo[]
  view?: 'grid' | 'list'
  onOpen?: () => void
}) {
  const bands = progress?.byDifficulty ?? {
    easy: { n: 0, c: 0, f: 0 },
    medium: { n: 0, c: 0, f: 0 },
    hard: { n: 0, c: 0, f: 0 },
  }
  const totalQuestions = topic.files.reduce((sum, f) => sum + f.count, 0)
  const totalAnswered = bands.easy.n + bands.medium.n + bands.hard.n
  const totalCorrect = bands.easy.c + bands.medium.c + bands.hard.c
  const accuracy = totalAnswered > 0 ? Math.round((100 * totalCorrect) / totalAnswered) : null
  const masteryVal = progress?.mastery ?? 0
  const isMastered =
    masteryVal >= 80 && bands.easy.n >= 20 && bands.medium.n >= 20 && bands.hard.n >= 20
  const subtopicCount = new Set(topic.files.flatMap(f => f.subtopics.map(s => s[0]))).size
  const visual = getTopicVisual(topic.topic, topic.section)
  const Icon = visual.icon

  const statusText = isMastered
    ? 'Mastered'
    : totalAnswered === 0
      ? 'Not started'
      : masteryVal >= 60
        ? 'Strong'
        : 'In progress'

  const statusColor = isMastered
    ? 'text-[var(--success)]'
    : totalAnswered === 0
      ? 'text-[var(--muted)]'
      : 'text-[var(--action)]'

  const levelsToShow: Difficulty[] =
    levelFilter === 'all' ? ['easy', 'medium', 'hard'] : [levelFilter]

  const compPct = totalQuestions > 0 ? Math.min(100, (totalAnswered / totalQuestions) * 100) : 0
  const topicHref = buildTopicHref(topic.key, levelFilter, null)

  const renderSubtopicMatches = () => {
    if (matchedSubtopics.length === 0) return null
    return (
      <div className="space-y-1.5 pt-1">
        {matchedSubtopics.slice(0, 3).map(sub => {
          const availLevels = (['easy', 'medium', 'hard'] as Difficulty[]).filter(
            lv => (sub.byDifficulty[lv] ?? 0) > 0,
          )
          const levelSummary = availLevels
            .map(lv => `${diffLabel(lv)} ${sub.byDifficulty[lv]}`)
            .join(' · ')
          const missingChosen = levelFilter !== 'all' && !availLevels.includes(levelFilter)
          return (
            <Link
              key={sub.label}
              to={buildTopicHref(topic.key, levelFilter, sub)}
              onClick={onOpen}
              className="flex items-start justify-between gap-2 px-2.5 py-2 rounded-lg bg-[var(--surface-alt)] hover:bg-[var(--action-soft)] text-[13px] text-[var(--ink)] hover:text-[var(--action)] no-underline transition-colors"
            >
              <span className="min-w-0 leading-snug">
                <span className="font-semibold block">{highlightMatch(sub.label, searchQuery)}</span>
                <span className="text-[12px] text-[var(--muted)] tabular-nums">
                  {sub.totalCount} Qs ({levelSummary})
                  {missingChosen ? ` · opens ${diffLabel(availLevels[0]!)}` : ''}
                </span>
              </span>
              <ArrowRight size={14} className="shrink-0 mt-1 text-[var(--muted)]" aria-hidden="true" />
            </Link>
          )
        })}
        {matchedSubtopics.length > 3 && (
          <div className="text-[12px] text-[var(--muted)] pl-1">
            +{matchedSubtopics.length - 3} more matching subtopics inside
          </div>
        )}
      </div>
    )
  }

  if (view === 'list') {
    return (
      <article className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
            style={{ backgroundColor: visual.bg, color: visual.tint }}
          >
            <Icon size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-[15px] font-bold text-[var(--ink)] m-0 leading-snug">
              <Link
                to={topicHref}
                onClick={onOpen}
                className="no-underline text-[var(--ink)] hover:text-[var(--action)]"
              >
                {highlightMatch(topic.topic, searchQuery)}
              </Link>
            </h3>
            <div className="text-[13px] text-[var(--muted)] tabular-nums flex flex-wrap items-center gap-x-2">
              <span>{totalAnswered} of {totalQuestions}</span>
              <span>· {subtopicCount} subtopics</span>
              {accuracy !== null && <span>· {accuracy}% acc.</span>}
              <span className={`font-semibold ${statusColor}`}>· {statusText}</span>
            </div>
            {renderSubtopicMatches()}
          </div>
        </div>

        <Link
          to={topicHref}
          onClick={onOpen}
          className="btn-touch inline-flex items-center justify-center gap-1.5 px-4 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] hover:border-[var(--action)] hover:text-[var(--action)] text-[13px] font-semibold text-[var(--ink)] transition-colors no-underline shrink-0"
        >
          <span>{levelFilter !== 'all' ? `${diffLabel(levelFilter)}` : totalAnswered === 0 ? 'Start' : 'Continue'}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </article>
    )
  }

  return (
    <article className="surface-card p-5 flex flex-col justify-between gap-4">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: visual.bg, color: visual.tint }}
          >
            <Icon size={19} aria-hidden="true" />
          </div>
          <span className={`inline-flex items-center gap-1 text-[13px] font-semibold shrink-0 ${statusColor}`}>
            {isMastered && <CheckCircle2 size={14} aria-hidden="true" />}
            {statusText}
          </span>
        </div>

        <div className="space-y-1">
          <h3 className="text-[16px] font-bold text-[var(--ink)] leading-snug m-0">
            <Link
              to={topicHref}
              onClick={onOpen}
              className="hover:text-[var(--action)] transition-colors no-underline text-[var(--ink)]"
            >
              {highlightMatch(topic.topic, searchQuery)}
            </Link>
          </h3>
          <p className="text-[13px] text-[var(--muted)] tabular-nums m-0">
            {totalAnswered} of {totalQuestions} solved · {subtopicCount} subtopics
            {accuracy !== null ? ` · ${accuracy}% acc.` : ''}
          </p>
        </div>

        {renderSubtopicMatches()}
      </div>

      <div className="space-y-2.5 pt-3 border-t border-[var(--line)]">
        <div className="progress-track !h-[5px]">
          <div className="progress-fill" style={{ width: `${compPct}%`, backgroundColor: isMastered ? 'var(--success)' : 'var(--action)' }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] tabular-nums text-[var(--muted)]">
          {levelsToShow.map(lv => {
            const b = bands[lv]
            const short = lv === 'easy' ? 'Easy' : lv === 'medium' ? 'Med' : 'Hard'
            const cap = topic.files.find(f => f.difficulty === lv)?.count ?? 0
            return (
              <span key={lv}>
                {short}:{' '}
                <strong className="text-[var(--ink)] font-semibold">
                  {b.n === 0 ? `0/${cap}` : `${b.c}/${b.n}`}
                </strong>
              </span>
            )
          })}
        </div>

        <Link
          to={topicHref}
          onClick={onOpen}
          className="btn-touch inline-flex items-center justify-between w-full px-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] hover:border-[var(--action)] hover:text-[var(--action)] text-[14px] font-semibold text-[var(--ink)] transition-colors no-underline"
        >
          <span>
            {levelFilter !== 'all'
              ? `Practice ${diffLabel(levelFilter)}`
              : totalAnswered === 0
                ? 'Start practicing'
                : `Continue · ${formatScore(masteryVal, 0)}%`}
          </span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  )
}
