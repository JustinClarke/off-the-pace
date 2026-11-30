// A titled card for one block of a Fan page ("The full order", "Race by race"). Title says what the reader learns.
import type { ReactNode } from 'react'

export interface FanSectionProps {
  title: ReactNode
  /** One line: how to read the visual ("Longer bar = more time lost behind another car"). */
  subtitle?: ReactNode
  /** Right-aligned slot: a small control or a link. */
  action?: ReactNode
  children: ReactNode
  className?: string
}

export default function FanSection({ title, subtitle, action, children, className = '' }: FanSectionProps) {
  return (
    <section className={`rounded-2xl border border-border bg-surface p-4 sm:p-6 ${className}`}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-[rgb(var(--color-text))]">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[13px] leading-snug text-muted">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      {children}
    </section>
  )
}
