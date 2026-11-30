// Compact segmented control "Fan | Engineer". Radiogroup semantics. On narrow screens the labels collapse to icons.
import type { ViewMode } from '../state/viewMode'

interface ModeToggleProps {
  value: ViewMode
  onChange: (mode: ViewMode) => void
  /** Accessible group name, e.g. "View mode" or "View mode for this page". */
  label?: string
  /** Always show text labels (feature header); otherwise icons only below sm. */
  alwaysLabels?: boolean
}

const FanIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
  </svg>
)
const EngineerIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" />
  </svg>
)

const OPTIONS: { value: ViewMode; label: string; Icon: () => JSX.Element }[] = [
  { value: 'fan', label: 'Fan', Icon: FanIcon },
  { value: 'engineer', label: 'Engineer', Icon: EngineerIcon },
]

export default function ModeToggle({ value, onChange, label = 'View mode', alwaysLabels = false }: ModeToggleProps) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border bg-[rgb(var(--color-bg))] p-0.5">
      {OPTIONS.map(({ value: v, label: text, Icon }) => {
        const on = value === v
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={text}
            title={`${text} view`}
            onClick={() => { if (!on) onChange(v) }}
            className={[
              'inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2 font-mono text-[10px] uppercase tracking-wider transition-colors',
              on
                ? 'bg-[rgb(var(--color-accent))] text-white'
                : 'text-muted hover:text-[rgb(var(--color-text))]',
            ].join(' ')}
          >
            <Icon />
            <span className={alwaysLabels ? '' : 'hidden sm:inline'}>{text}</span>
          </button>
        )
      })}
    </div>
  )
}
