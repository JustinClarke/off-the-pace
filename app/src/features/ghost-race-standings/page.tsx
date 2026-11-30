import { useSearchParams } from 'react-router-dom'
import FeaturePage from '../../ui/layout/FeaturePage'
import GhostStandingsChart from './GhostStandingsChart'
import { useIsFan } from '../../ui/fan'
import GhostFanView from './FanView'
import GhostFanNotes from './fanNotes'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { transform, toCsvRows } from './transform'
import './queries'
import { TryChips } from '../shared/tryChips'
import { defaultCircuit, pickChips } from '../shared/tryOptions'
import type { EraAffinityRow, CircuitOption, EraOption } from './queries'

const DEFAULT_ERA = 'post2022'
const MIN_RACES_OPTIONS = ['1', '2', '3']
const DEFAULT_MIN_RACES = '2'

function Select({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  disabled?: boolean
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium text-muted uppercase tracking-wider">{label}</label>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled || !options.length}
        className="bg-surface border border-border rounded px-3 py-1.5 text-sm font-mono
                   text-[rgb(var(--color-text))] focus:outline-none focus:ring-1 focus:ring-accent
                   disabled:opacity-40 cursor-pointer min-w-[180px]"
      >
        <option value="">-- select --</option>
        {options.map(o => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  )
}

export default function GhostStandingsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const fan = useIsFan()

  const urlCircuitId = searchParams.get('circuit') ?? ''
  const eraKey = searchParams.get('era') ?? DEFAULT_ERA
  const minRaces = searchParams.get('min') ?? DEFAULT_MIN_RACES

  const setParam = (key: string, value: string) =>
    setSearchParams(p => { value ? p.set(key, value) : p.delete(key); return p }, { replace: true })

  // Options are cross-season (eras), so no season dependency.
  const { data: opts, isLoading: optsLoading } = useQuery<{
    circuits: CircuitOption[]
    eras: EraOption[]
  }>('ghost-race-standings.options', {})

  const circuitOptions = (opts?.circuits ?? []).map(c => ({
    value: c.circuit_id,
    label: c.circuit_name,
  }))
  const eraOptions = (opts?.eras ?? []).map(e => ({
    value: e.era_key,
    label: e.era_label,
  }))

  // An explicit ?circuit wins; otherwise open on a well-known circuit from the loaded list (not written to the URL).
  const circuitId = urlCircuitId || defaultCircuit(circuitOptions)
  const chips = pickChips(circuitOptions, 3)
  const ready = Boolean(circuitId && eraKey)
  const { data, isLoading: dataLoading, error } = useQuery<EraAffinityRow[]>(
    'ghost-race-standings.data',
    { circuitId, eraKey },
    { enabled: ready }
  )

  // Pre-filter by minimum race count so the leader (and gap-to-leader) is the fastest
  // driver among the survivors, then rank.
  const minN = Number(minRaces) || 1
  const enoughRaces = (data ?? []).filter(r => r.n_obs >= minN)
  // Fan view: a driver with one race has no estimate (NULL), which would break the ranking and the CSV. Count them.
  const filtered = fan ? enoughRaces.filter(r => Number.isFinite(r.shrunk_affinity_s)) : enoughRaces
  const noEstimate = enoughRaces.length - filtered.length
  const result = filtered.length ? transform(filtered) : null

  // No driver at all at this (circuit, era) → genuine empty state; rows exist but all
  // fell below the min-races filter → a tailored "lower the filter" hint instead.
  const settled = ready && !dataLoading
  const noDataAtAll = settled && (data?.length ?? 0) === 0
  const allFilteredOut = settled && (data?.length ?? 0) > 0 && result === null

  const selectors = (
    <>
    <TryChips chips={chips} value={circuitId} onSelect={v => setParam('circuit', v)} />
    <div className="flex flex-wrap gap-4 mb-6">
      <Select
        label="Circuit"
        value={circuitId}
        onChange={v => setParam('circuit', v)}
        options={circuitOptions}
        disabled={optsLoading}
      />
      <Select
        label="Era"
        value={eraKey}
        onChange={v => setParam('era', v)}
        options={eraOptions}
        disabled={optsLoading}
      />
      <Select
        label="Min. races"
        value={minRaces}
        onChange={v => setParam('min', v)}
        options={MIN_RACES_OPTIONS.map(n => ({ value: n, label: `≥ ${n}` }))}
      />
    </div>
    </>
  )

  const eraLabel = result?.eraLabel ?? (eraKey === 'pre2022' ? '2018–2021' : '2022–2024')
  const csvFilename = circuitId
    ? `equal-car-record-${circuitId}-${eraKey}.csv`
    : 'equal-car-record.csv'

  return (
    <FeaturePage
      title="What If the Cars Were Equal?"
      hook="Re-rank every driver with the car advantage modelled out. An estimate of who's quickest, not a verdict."
      badges={[
        {
          label: 'What It Means',
          content: 'A driver topping the board at a circuit is estimated to be the quickest there once the car effect is modelled out, regardless of where their real machinery let them finish. It is an estimate of the driver\'s contribution, not a verdict.',
        },
        {
          label: 'Why It Matters',
          content: "Real finishing order is dominated by car performance. Equalising the car suggests which drivers may master a track and which were flattered by quick machinery and the confidence column tells you when there are too few races to trust the number.",
        },
        {
          label: "How It's Calculated",
          content: "Each lap's driver-skill residual (time left after fuel, tyre, rubber, ambient and constructor are removed) is averaged per driver per circuit within a regulation era, then shrunk toward the driver's era-wide mean (Bayesian, prior = 5 races). Eras split at the 2022 ground-effect change and are never blended. Negative = faster than the field.",
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      fanNotes={<GhostFanNotes />}
      fanEmptyHint="Try another circuit or era."
      provenance={{ dataWindow: eraLabel, nObs: result?.entries.length || undefined }}
      csvRows={result ? toCsvRows(result) : undefined}
      csvFilename={csvFilename}
      // Fan view also waits for the circuit list, so it never flashes "select a circuit" while the data boots.
      isLoading={(dataLoading && ready) || (fan && optsLoading)}
      error={error}
    >
      {/* Selectors stay mounted in every state so the user can always recover a
          dead-end selection (e.g. an era a circuit never raced in). */}
      {selectors}
      {!ready && !dataLoading && (
        <p className="text-sm text-muted py-6">Select a circuit and era above to see the equal-car track record.</p>
      )}
      {noDataAtAll && (
        <p className="text-sm text-muted py-6">No driver raced this circuit in the selected era try the other era.</p>
      )}
      {allFilteredOut && fan && noEstimate > 0 && (
        <p className="text-sm text-muted py-6">Nobody has raced here often enough in this era for an estimate. Try the other era or another circuit.</p>
      )}
      {allFilteredOut && !(fan && noEstimate > 0) && (
        <p className="text-sm text-muted py-6">No driver meets the minimum race count for this circuit and era lower the “Min. races” filter.</p>
      )}
      {result && fan && <GhostFanView result={result} noEstimate={noEstimate} />}
      {result && !fan && <GhostStandingsChart result={result} />}
    </FeaturePage>
  )
}
