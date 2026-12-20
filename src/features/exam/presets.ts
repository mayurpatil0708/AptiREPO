import type { Difficulty } from '../../domain/models.ts'

export interface TestPreset {
  id:
    | 'tcs'
    | 'infosys'
    | 'ccpp'
    | 'weak'
    | 'quant-focus'
    | 'reason-focus'
    | 'speed-drill'
    | 'mixed-mini'
  label: string
  category: 'training' | 'skill'
  note: string
  quantCount: number
  reasonCount: number
  levels: Difficulty[]
  durationMinutes: number
  penaltyText: string
}

export const BUILDER_PRESETS: readonly TestPreset[] = [
  {
    id: 'ccpp',
    label: 'CCPP Full Mock',
    category: 'training',
    note: 'Training preset (not official pattern)',
    quantCount: 30,
    reasonCount: 30,
    levels: ['easy', 'medium', 'hard'],
    durationMinutes: 60,
    penaltyText: '0.25',
  },
  {
    id: 'tcs',
    label: 'TCS NQT Style',
    category: 'training',
    note: 'Practice approximation',
    quantCount: 20,
    reasonCount: 10,
    levels: ['easy', 'medium'],
    durationMinutes: 35,
    penaltyText: '0.00',
  },
  {
    id: 'infosys',
    label: 'Infosys Style',
    category: 'training',
    note: 'Practice approximation',
    quantCount: 10,
    reasonCount: 20,
    levels: ['medium', 'hard'],
    durationMinutes: 40,
    penaltyText: '0.25',
  },
  {
    id: 'weak',
    label: 'Weak Areas Drill',
    category: 'skill',
    note: 'Targets lowest-scoring bands',
    quantCount: 0,
    reasonCount: 0,
    levels: ['easy', 'medium', 'hard'],
    durationMinutes: 15,
    penaltyText: '0.00',
  },
  {
    id: 'quant-focus',
    label: 'Quantitative Practice',
    category: 'skill',
    note: 'Pure Quant accuracy builder',
    quantCount: 25,
    reasonCount: 0,
    levels: ['easy', 'medium', 'hard'],
    durationMinutes: 30,
    penaltyText: '0.00',
  },
  {
    id: 'reason-focus',
    label: 'Reasoning Practice',
    category: 'skill',
    note: 'Pure logical & verbal sprint',
    quantCount: 0,
    reasonCount: 25,
    levels: ['easy', 'medium', 'hard'],
    durationMinutes: 25,
    penaltyText: '0.00',
  },
  {
    id: 'speed-drill',
    label: 'Speed Practice',
    category: 'skill',
    note: 'Fast-paced 20 Qs in 15 min',
    quantCount: 10,
    reasonCount: 10,
    levels: ['easy'],
    durationMinutes: 15,
    penaltyText: '0.00',
  },
  {
    id: 'mixed-mini',
    label: 'Mixed Mini Mock',
    category: 'skill',
    note: 'Balanced 20-question check-in',
    quantCount: 10,
    reasonCount: 10,
    levels: ['easy', 'medium'],
    durationMinutes: 20,
    penaltyText: '0.25',
  },
]
