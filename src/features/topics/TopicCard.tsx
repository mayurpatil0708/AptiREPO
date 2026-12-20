import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import type { Difficulty, TopicEntry, TopicProgress } from '../../domain/models.ts'
import { getTopicVisual } from '../../utils/topicIcons.ts'
import { formatScore } from '../../utils/format.ts'

export function TopicCard({
  topic,
  progress,
  levelFilter,
  matchedSubtopic = null,
  view = 'grid',
  onOpen,
}: {
  topic: TopicEntry
  progress: TopicProgress | undefined
  levelFilter: Difficulty | 'all'
  matchedSubtopic?: string | null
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

  if (view === 'list') {
    return (
      <article className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
            style={{ backgroundColor: visual.bg, color: visual.tint }}
          >
            <Icon size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <h3 className="text-[15px] font-bold text-[var(--ink)] m-0 leading-snug">
              <Link
                to={`/topics/${topic.key}`}
                onClick={onOpen}
                className="no-underline text-[var(--ink)] hover:text-[var(--action)]"
              >
                {topic.topic}
              </Link>
            </h3>
            <div className="text-[13px] text-[var(--muted)] tabular-nums flex flex-wrap items-center gap-x-2">
              <span>{totalAnswered} of {totalQuestions}</span>
              <span>· {subtopicCount} subtopics</span>
              {accuracy !== null && <span>· {accuracy}% acc.</span>}
              <span className={`font-semibold ${statusColor}`}>· {statusText}</span>
            </div>
            {matchedSubtopic && (
              <div className="pt-1">
                <Link
                  to={`/topics/${topic.key}?subtopic=${encodeURIComponent(matchedSubtopic)}`}
                  onClick={onOpen}
                  className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--action)] hover:underline no-underline"
                >
                  Open subtopic: {matchedSubtopic} <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>
        </div>

        <Link
          to={`/topics/${topic.key}`}
          onClick={onOpen}
          className="btn-touch inline-flex items-center justify-center gap-1.5 px-4 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] hover:border-[var(--action)] hover:text-[var(--action)] text-[13px] font-semibold text-[var(--ink)] transition-colors no-underline shrink-0"
        >
          <span>{totalAnswered === 0 ? 'Start' : 'Continue'}</span>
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
              to={`/topics/${topic.key}`}
              onClick={onOpen}
              className="hover:text-[var(--action)] transition-colors no-underline text-[var(--ink)]"
            >
              {topic.topic}
            </Link>
          </h3>
          <p className="text-[13px] text-[var(--muted)] tabular-nums m-0">
            {totalAnswered} of {totalQuestions} solved · {subtopicCount} subtopics
            {accuracy !== null ? ` · ${accuracy}% acc.` : ''}
          </p>
        </div>

        {matchedSubtopic && (
          <Link
            to={`/topics/${topic.key}?subtopic=${encodeURIComponent(matchedSubtopic)}`}
            onClick={onOpen}
            className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--action)] hover:underline no-underline"
          >
            <span>Subtopic: {matchedSubtopic}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        )}
      </div>

      <div className="space-y-2.5 pt-3 border-t border-[var(--line)]">
        <div className="progress-track !h-[5px]">
          <div className="progress-fill" style={{ width: `${compPct}%`, backgroundColor: isMastered ? 'var(--success)' : 'var(--action)' }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] tabular-nums text-[var(--muted)]">
          {levelsToShow.map(lv => {
            const b = bands[lv]
            const short = lv === 'easy' ? 'Easy' : lv === 'medium' ? 'Med' : 'Hard'
            return (
              <span key={lv}>
                {short}: <strong className="text-[var(--ink)] font-semibold">{b.n === 0 ? '—' : `${b.c}/${b.n}`}</strong>
              </span>
            )
          })}
        </div>

        <Link
          to={`/topics/${topic.key}`}
          onClick={onOpen}
          className="btn-touch inline-flex items-center justify-between w-full px-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] hover:border-[var(--action)] hover:text-[var(--action)] text-[14px] font-semibold text-[var(--ink)] transition-colors no-underline"
        >
          <span>{totalAnswered === 0 ? 'Start practicing' : `Continue · ${formatScore(masteryVal, 0)}%`}</span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  )
}
