// Fan colour semantics. Green = better, rose = worse, gold = your driver (see ui/favourite), accent red = brand and
// interactive only. Text shades are picked to pass WCAG AA on both the light and dark surfaces.
export type Tone = 'good' | 'bad' | 'neutral' | 'warn' | 'estimate'

export function toneText(tone: Tone | undefined): string {
  switch (tone) {
    case 'good': return 'text-emerald-700 dark:text-emerald-400'
    case 'bad': return 'text-rose-700 dark:text-rose-400'
    case 'warn': return 'text-amber-700 dark:text-amber-400'
    case 'estimate': return 'text-sky-700 dark:text-sky-300'
    default: return 'text-[rgb(var(--color-text))]'
  }
}

export function toneBar(tone: Tone | undefined): string {
  switch (tone) {
    case 'good': return 'bg-emerald-500'
    case 'bad': return 'bg-rose-500'
    case 'warn': return 'bg-amber-500'
    case 'estimate': return 'bg-sky-500'
    default: return 'bg-zinc-400 dark:bg-zinc-500'
  }
}

/** Tone for a signed difference where `better` says which sign is good. Values inside `deadband` are neutral. */
export function signTone(v: number, better: 'lower' | 'higher', deadband = 0): Tone {
  if (!Number.isFinite(v) || Math.abs(v) <= deadband) return 'neutral'
  const good = better === 'lower' ? v < 0 : v > 0
  return good ? 'good' : 'bad'
}
