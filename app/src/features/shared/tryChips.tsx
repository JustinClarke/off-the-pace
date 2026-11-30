import type { Chip } from './tryOptions'

export function TryChips({
  chips,
  value,
  onSelect,
}: {
  chips: Chip[]
  value: string
  onSelect: (v: string) => void
}) {
  if (!chips.length) return null
  return (
    <div className="flex flex-wrap items-center gap-2 mb-4" data-testid="try-chips">
      <span className="text-xs text-muted">Try:</span>
      {chips.map(c => (
        <button
          key={c.value}
          type="button"
          onClick={() => onSelect(c.value)}
          aria-pressed={c.value === value}
          className={`text-xs px-3 py-1 rounded-full border transition-colors ${
            c.value === value
              ? 'border-accent text-accent bg-accent/10'
              : 'border-border text-muted hover:border-accent/40 hover:text-[rgb(var(--color-text))]'
          }`}
        >
          {c.label}
        </button>
      ))}
    </div>
  )
}
