// The answer card that opens every Fan page: one plain-English headline computed from the data, an optional
// supporting line, an "Estimate" pill when the number comes from a model, and up to four headline stats.
import type { ReactNode } from 'react'
import StatTiles, { type Stat } from './StatTiles'
import { Pill } from './Pill'

export interface TakeawayProps {
  /** Small label above the headline. Default "The short answer". */
  eyebrow?: string
  /** One sentence, built from queried data. Keep it under ~20 words. */
  headline: ReactNode
  /** One or two supporting sentences: the context or the caveat that matters most. */
  detail?: ReactNode
  /** Mark the headline as a model estimate. true shows "Estimate"; a string sets the pill text. */
  estimate?: boolean | string
  /** Show a "Small sample" pill (the takeaway rests on few races or laps). */
  thin?: boolean
  stats?: Stat[]
  /** Extra content at the bottom of the card (e.g. a podium). */
  children?: ReactNode
}

export default function Takeaway({ eyebrow = 'The short answer', headline, detail, estimate, thin, stats, children }: TakeawayProps) {
  return (
    <section
      aria-label={eyebrow}
      data-testid="fan-takeaway"
      className="relative overflow-hidden rounded-2xl border border-border bg-surface p-5 sm:p-6 animate-slide-up"
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-[rgb(var(--color-accent))]" />
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-mono text-[11px] uppercase tracking-widest text-accent">{eyebrow}</p>
        {estimate && <Pill tone="estimate">{typeof estimate === 'string' ? estimate : 'Estimate'}</Pill>}
        {thin && <Pill tone="warn">Small sample</Pill>}
      </div>
      <p className="mt-2 text-xl font-semibold leading-snug tracking-tight text-[rgb(var(--color-text))] sm:text-2xl">{headline}</p>
      {detail && <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-muted">{detail}</p>}
      {stats && stats.length > 0 && <StatTiles stats={stats} className="mt-5" />}
      {children && <div className="mt-5">{children}</div>}
    </section>
  )
}
