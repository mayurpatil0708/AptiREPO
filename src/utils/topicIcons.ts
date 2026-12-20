import {
  ArrowLeftRight,
  BarChart2,
  Binary,
  Calculator,
  CalendarClock,
  CircleDot,
  Clock,
  Compass,
  Dices,
  Droplets,
  FlaskConical,
  Gauge,
  GitFork,
  Grid3x3,
  KeyRound,
  Landmark,
  Layers,
  ListOrdered,
  MessageSquareText,
  Percent,
  Scale,
  Ship,
  Shuffle,
  Sigma,
  Sparkles,
  TrendingUp,
  UsersRound,
  Zap,
  type LucideIcon,
} from 'lucide-react'

export interface TopicVisual {
  icon: LucideIcon
  tint: string
  bg: string
}

const QUANT_TINT = { tint: 'var(--action)', bg: 'var(--action-soft)' }
const INDIGO_TINT = { tint: 'var(--indigo)', bg: 'var(--indigo-soft)' }
const VIOLET_TINT = { tint: 'var(--violet)', bg: 'var(--review-bg)' }
const EMERALD_TINT = { tint: 'var(--success)', bg: 'var(--success-bg)' }
const AMBER_TINT = { tint: 'var(--warning)', bg: 'var(--warning-bg)' }

export function getTopicVisual(topicName: string, section?: string): TopicVisual {
  const n = topicName.toLowerCase()
  if (n.includes('speed maths')) return { icon: Zap, ...AMBER_TINT }
  if (n.includes('number system')) return { icon: Binary, ...INDIGO_TINT }
  if (n.includes('percentage')) return { icon: Percent, ...QUANT_TINT }
  if (n.includes('profit')) return { icon: TrendingUp, ...EMERALD_TINT }
  if (n.includes('ratio')) return { icon: Scale, ...VIOLET_TINT }
  if (n.includes('average')) return { icon: Calculator, ...QUANT_TINT }
  if (n.includes('mixture')) return { icon: FlaskConical, ...EMERALD_TINT }
  if (n.includes('interest')) return { icon: Landmark, ...AMBER_TINT }
  if (n.includes('speed, distance')) return { icon: Gauge, ...QUANT_TINT }
  if (n.includes('boats')) return { icon: Ship, ...INDIGO_TINT }
  if (n.includes('time & work') || n.includes('time and work')) return { icon: Clock, ...AMBER_TINT }
  if (n.includes('pipes')) return { icon: Droplets, ...QUANT_TINT }
  if (n.includes('permutation')) return { icon: Shuffle, ...VIOLET_TINT }
  if (n.includes('probability')) return { icon: Dices, ...EMERALD_TINT }
  if (n.includes('clocks')) return { icon: CalendarClock, ...INDIGO_TINT }
  if (n.includes('data interpretation')) return { icon: BarChart2, ...QUANT_TINT }

  if (n.includes('numerical reasoning')) return { icon: Sigma, ...INDIGO_TINT }
  if (n.includes('series')) return { icon: ArrowLeftRight, ...QUANT_TINT }
  if (n.includes('puzzle')) return { icon: Grid3x3, ...AMBER_TINT }
  if (n.includes('blood')) return { icon: GitFork, ...VIOLET_TINT }
  if (n.includes('direction')) return { icon: Compass, ...EMERALD_TINT }
  if (n.includes('order')) return { icon: ListOrdered, ...INDIGO_TINT }
  if (n.includes('seating')) return { icon: UsersRound, ...QUANT_TINT }
  if (n.includes('coding')) return { icon: KeyRound, ...VIOLET_TINT }
  if (n.includes('syllogism')) return { icon: Layers, ...INDIGO_TINT }
  if (n.includes('venn')) return { icon: CircleDot, ...EMERALD_TINT }
  if (n.includes('analogy')) return { icon: Sparkles, ...AMBER_TINT }
  if (n.includes('statement')) return { icon: MessageSquareText, ...VIOLET_TINT }

  return section === 'Reasoning Aptitude'
    ? { icon: Layers, ...VIOLET_TINT }
    : { icon: Calculator, ...QUANT_TINT }
}
