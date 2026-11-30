export interface Pillar {
  id: string
  label: string
  icon: string
  path: string
  description: string
  featureFlag?: string
}

export const pillars: Pillar[] = [
  {
    id: 'home',
    label: 'Home',
    icon: '⬡',
    path: '/',
    description: 'Project overview and navigation',
  },
  {
    id: 'ghost-car',
    label: 'Ghost Car',
    icon: '👻',
    path: '/ghost-car',
    description: 'Counterfactual standings, lap charts, and championship re-runs',
  },
  {
    id: 'lap-decomposition',
    label: 'Lap Decomposition',
    icon: '⧉',
    path: '/lap-decomposition',
    description: 'Seven-term additive identity enforced by CI on every lap',
  },
  {
    id: 'tyre-strategy',
    label: 'Tyre & Strategy',
    icon: '◎',
    path: '/tyre-strategy',
    description: 'Degradation, cliff survival, pit strategy, and recovery',
  },
  {
    id: 'aero',
    label: 'Aero & Conditions',
    icon: '≋',
    path: '/aero',
    description: 'Dirty air cost, track evolution, wind, altitude, field pace',
  },
  {
    id: 'race-craft',
    label: 'Race Craft',
    icon: '⚑',
    path: '/race-craft',
    description: 'Safety cars, VSCs and red flags on the lap they happened',
  },
  {
    id: 'drivers',
    label: 'Drivers',
    icon: '◈',
    path: '/drivers',
    description: 'Driver ratings, consistency, archetypes, circuit affinity',
  },
  {
    id: 'constructors',
    label: 'Constructors',
    icon: '⊞',
    path: '/constructors',
    description: 'Structural pace and circuit interaction matrices',
  },
  {
    id: 'ml',
    label: 'The Machine',
    icon: '◇',
    path: '/ml',
    description: 'Degradation prediction: live simulator and model metrics. Blind test on hold',
  },
  {
    id: 'query',
    label: 'Query Lab',
    icon: '⌗',
    path: '/query',
    description: 'DuckDB-Wasm SQL over all registered marts',
    featureFlag: 'queryLab',
  },
  {
    id: 'data-quality',
    label: 'Data Quality',
    icon: '✦',
    path: '/data-quality',
    description: 'Anomaly audit and coverage stats the DE view',
  },
  {
    id: 'how-it-works',
    label: 'How it works',
    icon: '⇢',
    path: '/how-it-works',
    description: 'How the data pipeline feeds the AI assistant, with one example answer and its sources',
  },
  {
    id: 'roadmap',
    label: 'Roadmap',
    icon: '◷',
    path: '/roadmap',
    description: 'Features designed but not yet shipped, and the data each one is waiting on',
  },
]
