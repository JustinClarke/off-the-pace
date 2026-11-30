// Two to four headline numbers, each with a label and a plain-English hint. Numbers use tabular figures.
import type { ReactNode } from 'react'
import { toneText, type Tone } from './tone'

export interface Stat {
  label: string
  value: ReactNode
  /** One short line that says what the number means ("faster than his teammate per lap"). */
  hint?: ReactNode
  tone?: Tone
}

export default function StatTiles({ stats, className = '' }: { stats: Stat[]; className?: string }) {
  // Phones never get three across (values such as "0.24s slower" do not fit): two columns, and with three tiles the
  // last takes the full row so there is no orphan.
  const cols = stats.length >= 4 ? 'grid-cols-2 sm:grid-cols-4' : stats.length === 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'
  const wide = stats.length === 3 ? 'last:col-span-2 sm:last:col-span-1' : ''
  return (
    <dl className={`grid gap-2 sm:gap-3 ${cols} ${className}`}>
      {stats.map((s, i) => (
        <div key={i} className={`min-w-0 rounded-xl border border-border bg-[rgb(var(--color-bg))] px-3 py-3 sm:px-4 ${wide}`}>
          <dt className="text-[12px] font-medium leading-tight text-muted">{s.label}</dt>
          <dd className={`mt-1 break-words text-xl font-bold leading-tight sm:text-2xl tabular-nums tracking-tight ${toneText(s.tone)}`}>{s.value}</dd>
          {s.hint && <dd className="mt-0.5 text-[12px] leading-snug text-muted">{s.hint}</dd>}
        </div>
      ))}
    </dl>
  )
}
