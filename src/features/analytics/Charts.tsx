import { useId } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { Difficulty } from '../../domain/models.ts'

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--surface)',
  borderColor: 'var(--line)',
  borderRadius: 12,
  color: 'var(--ink)',
  fontSize: 12,
}

export function DifficultyBarChart({
  byDiff,
}: {
  byDiff: Record<Difficulty, { c: number; w: number; b: number }>
}) {
  const data = (['easy', 'medium', 'hard'] as const).map(lv => {
    const d = byDiff[lv]
    const answered = d.c + d.w
    return {
      level: lv === 'easy' ? 'Easy' : lv === 'medium' ? 'Medium' : 'Hard',
      accuracy: answered > 0 ? Math.round((100 * d.c) / answered) : 0,
      answered,
      correct: d.c,
    }
  })

  const summary = data
    .map(d => (d.answered === 0 ? `${d.level}: No attempts` : `${d.level}: ${d.accuracy}% (${d.correct}/${d.answered})`))
    .join('; ')

  return (
    <div className="space-y-2">
      <div className="w-full h-60 min-w-0" role="img" aria-label={`Accuracy by difficulty. ${summary}`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
            <XAxis dataKey="level" stroke="var(--muted)" fontSize={12} />
            <YAxis domain={[0, 100]} stroke="var(--muted)" fontSize={12} unit="%" />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              formatter={(value, _name, item) => {
                const p = item?.payload as { answered?: number; correct?: number } | undefined
                if (!p || !p.answered) return ['No attempts', 'Accuracy']
                return [`${value}% (${p.correct ?? 0}/${p.answered})`, 'Accuracy']
              }}
            />
            <Bar dataKey="accuracy" fill="var(--action)" radius={[8, 8, 0, 0]} maxBarSize={56} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="sr-only">{summary}</div>
    </div>
  )
}

export function DailyTrendChart({
  points,
}: {
  points: { day: string; shortDay: string; solved: number; accuracy: number }[]
}) {
  const rawId = useId()
  const gradId = `accGrad-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const summary = points.length === 0
    ? 'No daily trend data yet.'
    : points
        .map(p => (p.solved === 0 ? `${p.day}: No attempts` : `${p.day}: ${p.accuracy}% (${p.solved} solved)`))
        .join('; ')

  return (
    <div className="space-y-2">
      <div className="w-full h-60 min-w-0" role="img" aria-label={`Daily accuracy trend. ${points.length} days shown.`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={points} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--action)" stopOpacity={0.3} />
                <stop offset="95%" stopColor="var(--action)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
            <XAxis dataKey="shortDay" stroke="var(--muted)" fontSize={11} interval="preserveStartEnd" minTickGap={18} />
            <YAxis domain={[0, 100]} stroke="var(--muted)" fontSize={12} unit="%" />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              formatter={(val, _name, item) => {
                const p = item?.payload as { solved?: number } | undefined
                if (!p || !p.solved) return ['No attempts', 'Accuracy']
                return [`${val}% (${p.solved} solved)`, 'Accuracy']
              }}
            />
            <Area
              type="monotone"
              dataKey="accuracy"
              stroke="var(--action)"
              strokeWidth={2.5}
              fill={`url(#${gradId})`}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="sr-only">{summary}</div>
    </div>
  )
}

export function SubjectComparisonChart({
  quantAcc,
  reasonAcc,
  quantN,
  reasonN,
}: {
  quantAcc: number
  reasonAcc: number
  quantN: number
  reasonN: number
}) {
  const data = [
    { subject: 'Quantitative', accuracy: quantAcc, answered: quantN },
    { subject: 'Reasoning', accuracy: reasonAcc, answered: reasonN },
  ]
  const summary = data
    .map(d => (d.answered === 0 ? `${d.subject}: No attempts` : `${d.subject}: ${d.accuracy}% (${d.answered} answered)`))
    .join('; ')

  return (
    <div className="space-y-2">
      <div className="w-full h-60 min-w-0" role="img" aria-label={`Accuracy by section. ${summary}`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
            <XAxis dataKey="subject" stroke="var(--muted)" fontSize={12} />
            <YAxis domain={[0, 100]} stroke="var(--muted)" fontSize={12} unit="%" />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              formatter={(val, _name, item) => {
                const p = item?.payload as { answered?: number } | undefined
                if (!p || !p.answered) return ['No attempts', 'Accuracy']
                return [`${val}% (${p.answered} answered)`, 'Accuracy']
              }}
            />
            <Bar dataKey="accuracy" fill="var(--indigo)" radius={[8, 8, 0, 0]} maxBarSize={68} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="sr-only">{summary}</div>
    </div>
  )
}

export function MasteryRadarChart({
  items,
}: {
  items: { label: string; score: number }[]
}) {
  const activeCount = items.filter(i => i.score > 0).length
  const summary = items.length === 0
    ? 'No topic mastery scores yet.'
    : items.map(i => `${i.label}: ${i.score}`).join('; ')

  const shortLabel = (val: string) => (val.length > 14 ? `${val.slice(0, 13)}…` : val)

  if (items.length < 3 || activeCount < 3) {
    return (
      <div className="space-y-2">
        <div
          className="w-full h-64 min-h-[240px] min-w-0"
          role="img"
          aria-label={`Topic mastery bar chart. ${items.length} topics shown.`}
        >
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={items} margin={{ top: 10, right: 16, left: -12, bottom: 28 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
              <XAxis
                dataKey="label"
                stroke="var(--muted)"
                fontSize={11}
                interval={0}
                angle={-25}
                textAnchor="end"
                height={56}
                tickFormatter={shortLabel}
              />
              <YAxis domain={[0, 100]} stroke="var(--muted)" fontSize={12} />
              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val) => [`${val}`, 'Mastery']} />
              <Bar dataKey="score" fill="var(--action)" radius={[8, 8, 0, 0]} maxBarSize={52} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="sr-only">{summary}</div>
        <p className="text-[12px] text-[var(--muted)] m-0">
          Bar view shown until 3 or more topics in this section have recorded mastery.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div
        className="w-full h-80 min-h-[300px] min-w-0"
        role="img"
        aria-label={`Topic mastery radar chart. ${items.length} topics shown.`}
      >
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <RadarChart data={items} outerRadius="56%" margin={{ top: 22, right: 36, bottom: 22, left: 36 }}>
            <PolarGrid stroke="var(--line)" />
            <PolarAngleAxis dataKey="label" stroke="var(--muted)" fontSize={11} tickFormatter={shortLabel} />
            <PolarRadiusAxis domain={[0, 100]} angle={30} stroke="var(--muted)" fontSize={11} tickCount={5} />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val) => [`${val}`, 'Mastery']} />
            <Radar name="Mastery" dataKey="score" stroke="var(--action)" fill="var(--action)" fillOpacity={0.28} isAnimationActive={false} />
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <div className="sr-only">{summary}</div>
    </div>
  )
}
