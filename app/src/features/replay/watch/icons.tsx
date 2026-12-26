// The few icons the player needs, drawn on a 24 px grid.
const SOLID = {
  play: 'M7 4.5v15l12.5-7.5z',
  pause: 'M6.5 5h4v14h-4zM13.5 5h4v14h-4z',
  lapPrev: 'M5 5h2.5v14H5zM19 5v14L9 12z',
  lapNext: 'M16.5 5H19v14h-2.5zM5 5l10 7-10 7z',
} as const
const LINES = {
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  help: 'M9 9.2a3 3 0 115 2.2c-1.2 1-2 1.5-2 3M12 18.2v.1',
  sync: 'M3 5h18v12H3zM8 21h8',
  route: 'M6 19a2 2 0 100-4 2 2 0 000 4zM18 9a2 2 0 100-4 2 2 0 000 4zM8 17h6a3.5 3.5 0 000-7h-4a3 3 0 010-6h6',
  swap: 'M4 8h13l-3.5-3.5M20 16H7l3.5 3.5',
  tower: 'M4 6h16M4 12h16M4 18h16',
  story: 'M5 4h14v12H9l-4 4z',
  duel: 'M4 7h10l-3-3M20 17H10l3 3M4 12h5M15 12h5',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  loop: 'M4 12a8 8 0 0114-5.3L20 9M20 4v5h-5M20 12a8 8 0 01-14 5.3L4 15M4 20v-5h5',
} as const

export type IconName = keyof typeof SOLID | keyof typeof LINES

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const solid = name in SOLID
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
      fill={solid ? 'currentColor' : 'none'} stroke={solid ? 'none' : 'currentColor'} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d={solid ? SOLID[name as keyof typeof SOLID] : LINES[name as keyof typeof LINES]} />
    </svg>
  )
}

/** Ten seconds back or forward. */
export function SkipIcon({ dir }: { dir: -1 | 1 }) {
  return (
    <svg width={26} height={26} viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <g transform={dir === 1 ? 'translate(28 0) scale(-1 1)' : undefined} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        <path d="M7.2 7.2A10 10 0 1 1 4 14.5" />
        <path d="M7.6 2.8v4.8h4.8" />
      </g>
      <text x="14" y="18" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="currentColor" style={{ fontFamily: 'var(--rp-mono)' }}>10</text>
    </svg>
  )
}
