// Fan control for a small set of options (2 to 6): big tap targets, radiogroup semantics. Use a native <select>
// for long lists (races, circuits); FeaturePage styles those for Fan view.
export interface Choice<V extends string> {
  value: V
  label: string
}

export default function ChoiceChips<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: Choice<V>[]; onChange: (v: V) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12px] font-medium text-muted">{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = o.value === value
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => { if (!on) onChange(o.value) }}
              className={[
                'h-10 rounded-full px-4 text-[14px] font-medium transition-colors',
                on
                  ? 'bg-[rgb(var(--color-text))] text-[rgb(var(--color-bg))]'
                  : 'border border-border bg-surface text-muted hover:text-[rgb(var(--color-text))]',
              ].join(' ')}
            >
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
