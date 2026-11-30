// A closed-by-default "(i) label" disclosure for caveats, method notes and data details. Native <details>, so it
// works without JS, is keyboard and screen-reader friendly, and keeps caveats on the page rather than dropping them.
import type { ReactNode } from 'react'

export default function InfoDisclosure({ label, children, defaultOpen = false, className = '' }: { label: ReactNode; children: ReactNode; defaultOpen?: boolean; className?: string }) {
  return (
    <details open={defaultOpen} className={`group rounded-xl border border-border bg-surface/60 ${className}`}>
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 px-4 py-2 text-[13px] font-medium text-muted transition-colors hover:text-[rgb(var(--color-text))] [&::-webkit-details-marker]:hidden">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="shrink-0">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" strokeLinecap="round" />
        </svg>
        <span className="flex-1">{label}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="shrink-0 transition-transform group-open:rotate-180">
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="px-4 pb-4 text-[14px] leading-relaxed text-muted">{children}</div>
    </details>
  )
}
