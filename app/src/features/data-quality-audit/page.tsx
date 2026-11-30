import { useProvenance } from '../../data/provenance'
import { useMemo } from 'react'
import FeaturePage from '../../ui/layout/FeaturePage'
import { RankedTable } from '../../ui/charts'
import type { RankedTableColumn } from '../../ui/charts'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { useRaceOptions } from '../shared/useRaceOptions'
import { transform, toCsvRows, unavailableRaces } from './transform'
import './queries'
import { useIsFan } from '../../ui/fan'
import DataQualityFanView from './FanView'
import type { QualityAuditRow, UnavailableRaceRow } from './queries'
import type { QualityResult } from './transform'

const columns: RankedTableColumn<QualityResult>[] = [
  { key: 'circuit_name', header: 'Race', align: 'left' },
  { key: 'total_laps', header: 'Total', align: 'right' },
  { key: 'usable_laps', header: 'Usable', align: 'right' },
  {
    key: 'pct_usable',
    header: 'Usable %',
    align: 'right',
    render: (v) => `${(v as number).toFixed(1)}%`,
    cellClass: (v) => {
      const n = v as number
      if (n >= 80) return 'text-emerald-400'
      if (n >= 70) return undefined
      return 'text-amber-400'
    },
  },
  { key: 'neutralised_laps', header: 'SC/VSC', align: 'right' },
  { key: 'rain_laps', header: 'Rain', align: 'right' },
  { key: 'out_in_laps', header: 'Out/In', align: 'right' },
  { key: 'anomaly_laps', header: 'Anomalies', align: 'right' },
]


export default function DataQualityAuditPage() {
  const prov = useProvenance()
  const { season } = useFilters()

  const { data, isLoading, error } = useQuery<QualityAuditRow[]>(
    'data-quality-audit.season',
    { season }
  )
  const { raceData, isLoading: racesLoading } = useRaceOptions(season)
  const fan = useIsFan()

  const nameMap = useMemo(
    () => Object.fromEntries(raceData.map(r => [r.race_id, r.circuit_name])),
    [raceData]
  )

  const result = data ? transform(data, nameMap) : null
  // TX-16: races with a recorded source gap (no lap rows) are listed with their reason.
  const { data: unavailableData } = useQuery<UnavailableRaceRow[]>(
    'data-quality-audit.unavailable',
    { season }
  )
  const unavailable = unavailableRaces(unavailableData ?? [], nameMap)

  return (
    <FeaturePage
      title="Data Quality Audit"
      hook="What fraction of laps actually made it into the model? See which races were hit by safety cars, wet weather, or anomalous laps and how the pipeline handled them."
      badges={[
        {
          label: 'What It Means',
          content: 'Usable % is the fraction of laps that passed all pipeline filters and were included in the skill and degradation models. The remaining laps were excluded because they occurred under neutralisation (SC/VSC), in wet conditions, at stint boundaries, or were flagged as anomalous.',
        },
        {
          label: 'Why It Matters',
          content: 'Low usable % races (incidents, rain) produce noisier model estimates. Races with many anomalies may show wider confidence intervals in the Ghost Car standings and degradation timeline features.',
        },
        {
          label: "How It's Calculated",
          content: 'The int_lap_anomaly_flags model applies a cascade of correction rules neutralisation (SC/VSC), weather, stint boundaries, and statistical outlier detection and outputs a boolean usable_for_modelling flag per lap.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion }}
      csvRows={data ? toCsvRows(data) : undefined}
      csvFilename={`data-quality-${season}.csv`}
      isLoading={isLoading || (fan && racesLoading)}
      error={error}
      isEmpty={!isLoading && result?.length === 0}
      fanNotes={
        <div className="flex flex-col gap-2">
          <p>"Usable" laps are those that passed every check and feed the driver and tyre models. The rest are left out because of safety cars, rain, pit laps or a lap far off the usual pace.</p>
          <p>Races with few usable laps (incidents, rain) give shakier estimates, including wider uncertainty in the equal-car standings and the tyre wear views.</p>
          <p>Each lap is checked in turn by the data pipeline and marked usable or not.</p>
        </div>
      }
      fanEmptyHint="Try another season."
    >
      {result && result.length > 0 && fan && <DataQualityFanView result={result} unavailable={unavailable} season={season} />}
      {result && result.length > 0 && !fan && (
        <section className="rounded-xl border border-border bg-white/[0.015] p-4 sm:p-5">
          <h2 className="text-sm font-semibold tracking-tight mb-1">Lap quality by race · {season}</h2>
          <p className="text-xs text-muted/70 mb-3">
            Sorted chronologically · green = ≥80% usable · amber = &lt;70%
          </p>
          <RankedTable rows={result} columns={columns} initialRows={30} />
        </section>
      )}
      {unavailable.length > 0 && !fan && (
        <section className="rounded-xl border border-border bg-white/[0.015] p-4 sm:p-5 mt-4">
          <h2 className="text-sm font-semibold tracking-tight mb-1">Races not available · {season}</h2>
          <ul className="text-xs text-muted/80 space-y-1">
            {unavailable.map(r => (
              <li key={r.race_id}>
                <span className="font-medium">{r.circuit_name}</span> (round {r.round}): {r.reason}
              </li>
            ))}
          </ul>
        </section>
      )}
    </FeaturePage>
  )
}
