import { useProvenance } from '../../data/provenance'
import FeaturePage from '../../ui/layout/FeaturePage'
import RankedTable from '../../ui/charts/RankedTable'
import { useIsFan } from '../../ui/fan'
import TeamAveragesFanView from './FanView'
import TeamAveragesFanNotes from './fanNotes'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { transform, toCsvRows } from './transform'
import type { TeamAverageRow } from './queries'
import './queries'

function fmt(v: unknown) {
  if (v === null || v === undefined) return ''
  const s = v as number
  return `${s >= 0 ? '+' : ''}${s.toFixed(3)}s`
}

function carClass(v: unknown) {
  const s = v as number | null
  if (s === null) return undefined
  if (s < -0.1) return 'text-green-400'
  if (s > 0.1) return 'text-red-400'
  return undefined
}

export default function ConstructorTeamAveragesPage() {
  const prov = useProvenance()
  const { season } = useFilters()
  const fan = useIsFan()

  const { data, isLoading, error } = useQuery<TeamAverageRow[]>(
    'constructor-team-averages.season',
    { season }
  )

  const entries = data ? transform(data) : []

  return (
    <FeaturePage
      title="Constructor Team Averages"
      hook="Each team's cars on the same laps: the car term, dirty-air cost, and driver-skill average, with every driver counted once and teammates never paired."
      badges={[
        {
          label: 'What It Means',
          content: 'Negative car term = faster car than the field. Each team is the equal-weight average of its drivers, so a team is not judged on one driver alone.',
        },
        {
          label: 'Not Paired',
          content: 'Drivers are not compared head to head. Cross-team gaps mostly measure the car, so the page shows each team on its own.',
        },
        {
          label: 'Blank Cells',
          content: 'An empty cell means no measured reading for that team. It is not zero. The car term uses measured laps only, so a team with none has no car term and no rank.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      fanNotes={<TeamAveragesFanNotes />}
      fanEmptyHint="Try another season."
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion }}
      csvRows={entries.length ? toCsvRows(entries) : undefined}
      csvFilename={`constructor-team-averages-${season}.csv`}
      isLoading={isLoading}
      error={error}
      isEmpty={!isLoading && entries.length === 0}
    >
      {entries.length > 0 && fan && <TeamAveragesFanView entries={entries} season={season} />}
      {entries.length > 0 && !fan && (
        <section className="rounded-xl border border-border bg-white/[0.015] p-4 sm:p-5">
          <h2 className="text-sm font-semibold tracking-tight mb-1">Team averages {season}</h2>
          <p className="text-xs text-muted mb-4">
            Sorted by car term (lowest = fastest car). Training-eligible laps only.
          </p>
          <RankedTable
              rows={entries}
              columns={[
                { key: 'rank', header: '#', align: 'right', render: v => (v === null || v === undefined ? '' : String(v)) },
                { key: 'constructor', header: 'Constructor', align: 'left' },
                { key: 'drivers', header: 'Drivers', align: 'right' },
                { key: 'laps', header: 'Laps', align: 'right', cellClass: () => 'text-muted' },
                {
                  key: 'constructor_measured_laps_n',
                  header: 'Car laps',
                  align: 'right',
                  cellClass: () => 'text-muted',
                },
                {
                  key: 'car_s',
                  header: 'Car term',
                  align: 'right',
                  render: v => fmt(v),
                  cellClass: carClass,
                },
                { key: 'dirty_air_s', header: 'Dirty-air tax', align: 'right', render: v => (v === null || v === undefined ? 'unavailable' : fmt(v)), cellClass: v => (v === null || v === undefined ? 'text-muted' : '') },
                { key: 'driver_skill_s', header: 'Driver skill', align: 'right', render: v => fmt(v) },
              ]}
            />
        </section>
      )}
    </FeaturePage>
  )
}
