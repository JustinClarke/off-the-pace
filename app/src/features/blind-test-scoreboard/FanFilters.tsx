// Fan filters for the scoreboard: tyre chips and a circuit picker. Only offers tyres that were used at the chosen
// circuit, and drops a tyre choice that a new circuit does not have, so a fan never lands on an empty page.
import { ChoiceChips } from '../../ui/fan'
import type { ScoreboardRow } from './queries'
import { circuitLabel, compoundLabel } from './fanTakeaway'

const ALL = 'all'

export interface FanFiltersProps {
  rows: ScoreboardRow[]
  compounds: string[]
  circuits: string[]
  compound: string | null
  circuit: string | null
  onCompound: (c: string | null) => void
  onCircuit: (c: string | null) => void
}

export default function FanFilters({ rows, compounds, circuits, compound, circuit, onCompound, onCircuit }: FanFiltersProps) {
  const used = (key: string) => new Set(rows.filter((r) => r.circuit_key === key).map((r) => r.compound))
  const here = circuit ? used(circuit) : null
  const options = compounds.filter((c) => !here || here.has(c))

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:gap-6">
      <ChoiceChips
        label="Tyre"
        value={compound ?? ALL}
        options={[{ value: ALL, label: 'All' }, ...options.map((c) => ({ value: c, label: compoundLabel(c) }))]}
        onChange={(v) => onCompound(v === ALL ? null : v)}
      />
      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] font-medium text-muted">Circuit</span>
        <select
          value={circuit ?? ''}
          onChange={(e) => {
            const next = e.target.value || null
            if (next && compound && !used(next).has(compound)) onCompound(null)
            onCircuit(next)
          }}
          className="w-full border border-border bg-surface text-[rgb(var(--color-text))] sm:w-72"
        >
          <option value="">All circuits</option>
          {circuits.map((c) => (
            <option key={c} value={c}>{circuitLabel(c)}</option>
          ))}
        </select>
      </label>
    </div>
  )
}
