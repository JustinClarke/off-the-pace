// Small rounded label: "Estimate", "Small sample", a tier name. Never colour alone: the text always says it.
import type { ReactNode } from 'react'
import type { Tone } from './tone'

const PILL: Record<Tone, string> = {
  good: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
  bad: 'bg-rose-500/10 text-rose-700 ring-rose-500/30 dark:text-rose-300',
  warn: 'bg-amber-500/10 text-amber-800 ring-amber-500/30 dark:text-amber-300',
  estimate: 'bg-sky-500/10 text-sky-800 ring-sky-500/30 dark:text-sky-300',
  neutral: 'bg-[rgb(var(--color-text)/0.06)] text-muted ring-border',
}

export function Pill({ tone = 'neutral', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${PILL[tone]}`}>
      {children}
    </span>
  )
}
