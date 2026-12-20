import { useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, BarChart3, Clock, Target } from 'lucide-react'
import type { Difficulty } from '../domain/models.ts'
import { db } from '../store/db.ts'
import { DEFAULT_PROFILE } from '../store/profile.ts'
import { useCatalog } from '../hooks/useCatalog.ts'
import { getTopicByKey } from '../data/catalog.ts'
import { computeAllTimeProgress } from '../features/analytics/aggregate.ts'
import { Launcher } from '../features/topics/Launcher.tsx'
import { ProgressRing } from '../components/ProgressRing.tsx'
import { Banner, EmptyState, SkeletonCard } from '../components/Status.tsx'
import { formatDateTime, formatElapsed } from '../utils/dates.ts'
import { formatMarks, formatPct, formatScore } from '../utils/format.ts'
import { getTopicVisual } from '../utils/topicIcons.ts'

export default function Topic() {
  const { topicKey } = useParams()
  const [params] = useSearchParams()
  const { manifest, loading, error } = useCatalog()
  const attempts = useLiveQuery(() => db.attempts.toArray(), [], [])
  const profile = useLiveQuery(() => db.profile.get('profile'), [], DEFAULT_PROFILE)
  const sessions = useLiveQuery(() => db.sessions.where('status').equals('submitted').reverse().sortBy('submittedAt'), [], [])

  const topic = useMemo(
    () => (manifest && topicKey ? getTopicByKey(manifest, topicKey) : undefined),
    [manifest, topicKey],
  )
  const progress = useMemo(
    () => (manifest && topic ? computeAllTimeProgress(attempts, manifest).byTopic.get(topic.key) : undefined),
    [manifest, topic, attempts],
  )

  const topicStats = useMemo(() => {
    if (!topic) return { answered: 0, correct: 0, avgMs: null as number | null }
    const rows = attempts.filter(a => a.ref.topicKey === topic.key && a.correct !== null)
    const correct = rows.filter(a => a.correct).length
    const avgMs = rows.length > 0 ? rows.reduce((s, a) => s + a.activeMs, 0) / rows.length : null
    return { answered: rows.length, correct, avgMs }
  }, [attempts, topic])

  const recentSessions = useMemo(() => {
    if (!topic) return []
    return sessions
      .filter(s => s.items.some(it => it.ref.topicKey === topic.key))
      .slice(0, 4)
  }, [sessions, topic])

  const initialSubtopics = useMemo(() => {
    const sub = params.get('subtopic')
    return sub ? [sub] : undefined
  }, [params])

  // Smart difficulty resolution: honor ?level= when it has matching questions,
  // otherwise auto-select a difficulty that actually contains the requested subtopic (e.g. Hard-only subtopics!)
  const initialLevels = useMemo(() => {
    const lvParam = params.get('level')
    const reqLevel =
      lvParam === 'easy' || lvParam === 'medium' || lvParam === 'hard' ? (lvParam as Difficulty) : null
    if (!topic) return reqLevel ? [reqLevel] : undefined
    if (initialSubtopics && initialSubtopics.length > 0) {
      const subSet = new Set(initialSubtopics)
      const avail = (['easy', 'medium', 'hard'] as Difficulty[]).filter(lv => {
        const f = topic.files.find(file => file.difficulty === lv)
        return f ? f.subtopics.some(([label, cnt]) => subSet.has(label) && cnt > 0) : false
      })
      if (reqLevel && avail.includes(reqLevel)) return [reqLevel]
      if (avail.length > 0) return [avail[0]!]
    }
    if (reqLevel) return [reqLevel]
    return [profile?.preferredDifficulty ?? 'easy']
  }, [params, topic, initialSubtopics, profile?.preferredDifficulty])

  if (loading && !manifest) {
    return (
      <div className="space-y-4">
        <SkeletonCard lines={2} />
        <SkeletonCard lines={5} />
      </div>
    )
  }

  if (error && !manifest) {
    return <Banner tone="danger" title="Catalog unavailable">{error}</Banner>
  }

  if (!manifest || !topic) {
    return (
      <EmptyState
        title="Topic not found"
        description="This topic does not exist in the current catalog."
        action={
          <Link to="/topics" className="btn-touch inline-flex items-center px-4 rounded-xl bg-[var(--action)] text-[var(--on-action)] text-sm font-semibold no-underline">
            Back to Topics
          </Link>
        }
      />
    )
  }

  const totalQuestions = topic.files.reduce((sum, f) => sum + f.count, 0)
  const totalDistinct = progress
    ? progress.byDifficulty.easy.n + progress.byDifficulty.medium.n + progress.byDifficulty.hard.n
    : 0
  const visual = getTopicVisual(topic.topic, topic.section)
  const Icon = visual.icon

  return (
    <div className="space-y-6">
      {/* Compact Topic Header */}
      <section className="space-y-4 pb-5 border-b border-[var(--line)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <Link
              to={topic.section === 'Reasoning Aptitude' ? '/topics?section=reasoning' : '/topics'}
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] no-underline min-h-[32px]"
            >
              <ArrowLeft size={14} aria-hidden="true" /> {topic.section}
            </Link>
            <div className="flex items-start gap-3">
              <span
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                style={{ backgroundColor: visual.bg, color: visual.tint }}
              >
                <Icon size={20} aria-hidden="true" />
              </span>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--ink)] m-0 leading-tight">
                {topic.topic}
              </h1>
            </div>
          </div>

          <Link
            to="/analytics"
            className="btn-touch inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] no-underline"
          >
            <BarChart3 size={15} aria-hidden="true" /> Analytics
          </Link>
        </div>

        {/* Hairline Metrics Summary (no nested boxes) */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px] tabular-nums">
          <span className="inline-flex items-center gap-2">
            <ProgressRing value={progress?.mastery ?? 0} size={32} stroke={3.5} label="Topic mastery" hasData={totalDistinct > 0} />
            <span className="text-[var(--muted)]">Mastery <strong className="text-[var(--ink)]">{totalDistinct > 0 ? `${formatScore(progress?.mastery ?? 0, 1)}%` : '—'}</strong></span>
          </span>
          <span className="text-[var(--muted)] inline-flex items-center gap-1.5">
            <Target size={14} aria-hidden="true" />
            <strong className="text-[var(--ink)]">{totalDistinct}</strong> of {totalQuestions} solved
          </span>
          <span className="text-[var(--muted)]">
            Accuracy <strong className="text-[var(--ink)]">{formatPct(topicStats.correct, topicStats.answered)}</strong>
          </span>
          <span className="text-[var(--muted)] inline-flex items-center gap-1.5">
            <Clock size={14} aria-hidden="true" />
            Avg <strong className="text-[var(--ink)]">{topicStats.avgMs !== null ? formatElapsed(topicStats.avgMs) : '—'}</strong>
          </span>
        </div>
      </section>

      {/* Practice Launcher */}
      <Launcher
        key={`${topic.key}:${(initialLevels ?? []).join(',')}:${(initialSubtopics ?? []).join(',')}`}
        manifest={manifest}
        topic={topic}
        initialLevels={initialLevels}
        initialSubtopics={initialSubtopics}
      />

      {/* Previous Topic Performance */}
      {recentSessions.length > 0 && (
        <section className="surface-card p-5 sm:p-6 space-y-3">
          <h2 className="text-base font-bold text-[var(--ink)] m-0">Recent sessions in this topic</h2>
          <div className="data-table-scroll">
            <table className="w-full text-sm border-collapse tabular-nums">
              <thead>
                <tr className="bg-[var(--surface-alt)] border-b border-[var(--line)]">
                  <th scope="col" className="text-left px-4 py-2 font-semibold">Session</th>
                  <th scope="col" className="text-left px-4 py-2 font-semibold">Completed</th>
                  <th scope="col" className="text-right px-4 py-2 font-semibold">Score</th>
                  <th scope="col" className="text-right px-4 py-2 font-semibold">Review</th>
                </tr>
              </thead>
              <tbody>
                {recentSessions.map(s => {
                  const sa = attempts.filter(a => a.sessionId === s.id)
                  const marksH = sa.reduce((sum, a) => sum + a.marksHundredths, 0)
                  return (
                    <tr key={s.id} className="border-b last:border-b-0 border-[var(--line)]">
                      <td className="px-4 py-2.5 font-medium">{s.label}</td>
                      <td className="px-4 py-2.5 text-[var(--muted)]">{s.submittedAt ? formatDateTime(s.submittedAt) : '—'}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatMarks(marksH)} / {s.items.length}</td>
                      <td className="px-4 py-2.5 text-right">
                        <Link to={`/results/${s.id}`} className="text-[var(--action)] font-semibold hover:underline no-underline">
                          View
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
