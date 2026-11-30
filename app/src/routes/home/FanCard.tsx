// The one Fan navigation card, shared by the Fan home page and the Fan pillar index pages so they look alike.
// A whole card is one link: a mini visual (decorative), a question-style title and a one-line hook.
// "big" and "tile" stack the visual above the words; "row" puts it beside them for long lists.
import type { ComponentType, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, useReducedMotion } from 'framer-motion'

export interface FanCardProps {
  to: string
  title: string
  hook?: string
  Viz?: ComponentType
  /** Shown in the visual box when there is no mini visual for this page. */
  fallback?: ReactNode
  variant?: 'big' | 'tile' | 'row'
  /** Heading level of the title, to keep the page outline in order. */
  as?: 'h2' | 'h3'
}

const CARD =
  'group flex h-full rounded-2xl border border-border bg-surface p-4 transition-all ' +
  'hover:-translate-y-0.5 hover:border-[rgb(var(--color-accent))]/60 motion-reduce:transform-none motion-reduce:transition-none ' +
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgb(var(--color-accent))]'

const BOX = {
  big: 'mb-4 h-28 w-full',
  tile: 'mb-3 h-24 w-full',
  row: 'h-16 w-20 shrink-0 sm:w-24',
}

const TITLE = {
  big: 'text-lg font-bold leading-snug',
  tile: 'text-base font-semibold leading-snug',
  row: 'text-[15px] font-semibold leading-snug',
}

/** With reduced motion, `initial={false}` makes every mini visual appear in its final state: no draw-in, no pulses. */
function Still({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion()
  const inner = <div key="viz" className="flex h-full w-full items-center justify-center">{children}</div>
  return reduce ? <AnimatePresence initial={false}>{inner}</AnimatePresence> : inner
}

export default function FanCard({ to, title, hook, Viz, fallback, variant = 'tile', as: Heading = 'h3' }: FanCardProps) {
  const row = variant === 'row'
  return (
    <Link to={to} className={`${CARD} ${row ? 'items-center gap-3' : 'flex-col'}`}>
      <div
        aria-hidden
        className={`${BOX[variant]} overflow-hidden rounded-xl border border-border bg-[rgb(var(--color-bg))] p-2 text-muted`}
      >
        <Still>{Viz ? <Viz /> : fallback}</Still>
      </div>
      <div className="min-w-0 flex-1">
        <Heading className={`${TITLE[variant]} tracking-tight text-[rgb(var(--color-text))] transition-colors group-hover:text-accent`}>
          {title}
        </Heading>
        {hook && <p className={`mt-1 leading-snug text-muted ${variant === 'big' ? 'text-[14px]' : 'text-[13px]'}`}>{hook}</p>}
      </div>
    </Link>
  )
}
