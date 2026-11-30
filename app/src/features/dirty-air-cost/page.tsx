import { useProvenance } from '../../data/provenance'
import { useSearchParams } from 'react-router-dom'
import FeaturePage from '../../ui/layout/FeaturePage'
import { RankedTable } from '../../ui/charts'
import type { RankedTableColumn } from '../../ui/charts'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { useRaceOptions } from '../shared/useRaceOptions'
import { transform, toCsvRows, isMeasured } from './transform'
import './queries'
import type { DirtyAirCostRow } from './queries'
import type { DirtyAirRow } from './transform'
import { fanDefaultRace, useIsFan } from '../../ui/fan'
import DirtyAirCostFanView from './FanView'
import { useDropStaleRace } from '../shared/useDropStaleRace'

const dash = '—'

const columns: RankedTableColumn<DirtyAirRow>[] = [
  { key: 'rank', header: '#', align: 'right', render: (v) => (v === null ? dash : String(v)) },
  { key: 'driver_id', header: 'Driver', align: 'left' },
  {
    key: 'total_dirty_air_cost_s',
    header: 'Total Cost',
    align: 'right',
    render: (v) => (v === null ? dash : `${(v as number).toFixed(2)}s`),
    cellClass: (v) => {
      if (v === null) return 'text-muted'
      const n = v as number
      if (n >= 5) return 'text-red-400'
      if (n >= 2) return 'text-amber-400'
      return undefined
    },
  },
  {
    key: 'avg_tax_s',
    header: 'Avg/Lap',
    align: 'right',
    render: (v) => (v === null ? dash : `${(v as number).toFixed(3)}s`),
  },
  { key: 'taxed_laps', header: 'Taxed Laps', align: 'right', render: (v) => (v === null ? dash : String(v)) },
  { key: 'total_laps', header: 'Total Laps', align: 'right' },
]

export default function DirtyAirCostPage() {
  const prov = useProvenance()
  const { season } = useFilters()
  const [searchParams, setSearchParams] = useSearchParams()
  const raceId = searchParams.get('race') ?? ''

  useDropStaleRace(season, setSearchParams)

  const { raceOptions, isLoading: racesLoading } = useRaceOptions(season)

  // Fan view opens on the season's latest race (not written to the URL); Engineer view keeps the explicit choice.
  const fan = useIsFan()
  const effectiveRace = fanDefaultRace(raceId, raceOptions, fan)

  const { data, isLoading, error } = useQuery<DirtyAirCostRow[]>(
    'dirty-air-cost.race',
    { season, raceId: effectiveRace || '' }
  )

  // A driver's total can be unmeasured (NULL). Fan view leaves such a driver out and counts them; Engineer view keeps
  // them in the table, last and unranked, with dashes.
  const result = data ? transform(data) : null
  const measured = result?.filter(isMeasured) ?? []
  const unmeasured = (result?.length ?? 0) - measured.length
  const circuitLabel = raceId
    ? raceOptions.find(r => r.value === raceId)?.label ?? raceId
    : null

  return (
    <FeaturePage
      title="Dirty Air Cost"
      hook="Which drivers spent the most time in disturbed airflow, and how many seconds did it cost them? The dirty air model estimates the pace penalty from following another car at close range, lap by lap."
      badges={[
        {
          label: 'What It Means',
          content: 'Total Cost is the race-end cumulative dirty air penalty in seconds. A driver fighting through traffic all race, or stuck behind a slower car they cannot pass, accumulates the largest penalty.',
        },
        {
          label: 'Why It Matters',
          content: 'Dirty air is the hidden tax on racecraft. A high total cost can explain why a competitive car finished lower than expected and why circuits with close racing (Monaco, Hungary) systematically hurt mid-field drivers more than overtaking tracks (Monza, Spa).',
        },
        {
          label: "How It's Calculated",
          content: 'If a driver spent the previous lap less than 1.5 s behind the car ahead through the middle third of the lap, this lap is charged one dirty-air coefficient (a single OLS slope shared by every circuit and season); otherwise it is charged nothing. The race total is the sum of those charges. The first lap of each stint and the lap after a safety car, VSC or red flag lap are never charged; pit laps are not scored.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion }}
      csvRows={data ? toCsvRows(data) : undefined}
      csvFilename={`dirty-air-${effectiveRace || season}.csv`}
      isLoading={isLoading || (fan && racesLoading)}
      error={error}
      isEmpty={(fan && !racesLoading && !raceOptions.length) || (!isLoading && !!effectiveRace && !!result && (fan ? measured : result).length === 0)}
      fanNotes={
        <div className="flex flex-col gap-2">
          <p>The total is how many seconds, added up over the race, the model thinks each driver lost by running close behind another car. A driver fighting through traffic, or stuck behind a slower car, collects the most.</p>
          <p>It can help explain why a quick car finished lower than expected, and why tracks where passing is hard tend to hurt drivers in the middle of the field.</p>
          <p>A lap is charged when the lap before it was spent less than 1.5 seconds behind the car ahead through the middle of the lap. Every charged lap costs the same estimated amount at every track. The first lap on new tyres, laps after a safety car or red flag, and pit laps are not charged.</p>
        </div>
      }
      fanEmptyHint="Try another race or season. Some races have no usable laps."
    >
      <div className="flex flex-col gap-1 mb-6">
        <label className="text-xs font-medium text-muted uppercase tracking-wider">Race</label>
        <select
          value={effectiveRace}
          onChange={e =>
            setSearchParams(p => {
              e.target.value ? p.set('race', e.target.value) : p.delete('race')
              return p
            }, { replace: true })
          }
          disabled={racesLoading}
          className="bg-surface border border-border rounded px-3 py-1.5 text-sm font-mono
                     text-[rgb(var(--color-text))] focus:outline-none focus:ring-1 focus:ring-accent
                     disabled:opacity-40 cursor-pointer min-w-[220px]"
        >
          <option value="">  select a race  </option>
          {raceOptions.map(o => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>

      {!raceId && !fan && (
        <p className="text-sm text-muted py-8 text-center">Select a race to view the dirty air cost leaderboard.</p>
      )}

      {result && fan && effectiveRace && measured.length > 0 && <DirtyAirCostFanView result={measured} unmeasured={unmeasured} />}
      {result && !fan && raceId && result.length > 0 && (
        <div className="flex flex-col gap-4">
          {circuitLabel && (
            <p className="text-xs text-muted uppercase tracking-wider font-mono">
              {circuitLabel} · {season}
            </p>
          )}
          <section className="rounded-xl border border-border bg-white/[0.015] p-4 sm:p-5">
            <h2 className="text-sm font-semibold tracking-tight mb-3">Dirty air cost by driver</h2>
            <RankedTable rows={result} columns={columns} />
            {unmeasured > 0 && (
              <p className="text-xs text-muted mt-2">
                {dash} = not measured for this race; {unmeasured === 1 ? 'that driver is' : 'those drivers are'} listed last and not ranked.
              </p>
            )}
          </section>
        </div>
      )}
    </FeaturePage>
  )
}
