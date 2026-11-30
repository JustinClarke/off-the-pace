import { useProvenance } from '../../data/provenance'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import FeaturePage from '../../ui/layout/FeaturePage'
import { RankedTable } from '../../ui/charts'
import type { RankedTableColumn } from '../../ui/charts'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { transform, toCsvRows } from './transform'
import './queries'
import { useIsFan } from '../../ui/fan'
import CornerPhaseFanView from './FanView'
import type { CornerPhaseResult } from './transform'

function zClass(v: unknown): string | undefined {
  if (v === null) return 'text-muted'
  const n = v as number
  if (n <= -0.25) return 'text-emerald-400'
  if (n >= 0.25) return 'text-red-400'
  return undefined
}

function fmtZ(v: unknown): string {
  if (v === null) return '—'
  const n = v as number
  return (n >= 0 ? '+' : '') + n.toFixed(2)
}

function fmtIndex(v: unknown): string {
  if (v === null) return '—'
  const n = v as number
  return (n >= 0 ? '+' : '') + n.toFixed(2)
}

const columns: RankedTableColumn<CornerPhaseResult>[] = [
  { key: 'rank', header: '#', align: 'right', render: v => v === null ? '—' : String(v) },
  { key: 'driver_id', header: 'Driver', align: 'left' },
  {
    key: 'braking_skill_z',
    header: 'Braking (z)',
    align: 'right',
    render: fmtZ,
    cellClass: zClass,
  },
  {
    key: 'mid_corner_skill_z',
    header: 'Mid-corner (z)',
    align: 'right',
    render: fmtZ,
    cellClass: zClass,
  },
  {
    key: 'exit_skill_z',
    header: 'Exit (z)',
    align: 'right',
    render: fmtZ,
    cellClass: zClass,
  },
  {
    key: 'corner_skill_index',
    header: 'Skill Index',
    align: 'right',
    render: fmtIndex,
    cellClass: zClass,
  },
  { key: 'mapped_corners', header: 'Corners', align: 'right' },
]

export default function CornerPhaseSkillPage() {
  const prov = useProvenance()
  const { season } = useFilters()
  const { isFavourite } = useFavouriteDriver()

  const { data, isLoading, error } = useQuery<CornerPhaseResult[]>(
    'corner-phase-skill.season',
    { season }
  )

  const fan = useIsFan()
  const result = data ? transform(data) : null

  return (
    <FeaturePage
      title="Corner-Phase Skill"
      hook="Which drivers gain time at entry, apex, or exit ranked by skill in equal machinery? Car effect is removed before scoring so fast cars don't inflate their drivers' rankings."
      badges={[
        {
          label: 'What It Means',
          content: 'Negative z-scores = faster than field average for that phase (after removing the car effect). Skill Index sums all three phases. Lower = faster overall corner driver.',
        },
        {
          label: 'Why It Matters',
          content: 'Without car-effect removal, rankings reflect car speed, not driver skill Stroll and Verstappen appear near Alonso and Hamilton because of machinery, not technique. Ghost-car recombination gives an estimate of who is quick in corners with the car effect modelled out.',
        },
        {
          label: "How It's Calculated",
          content: 'For each corner, the model subtracts the car\'s average geometry (braking point, apex speed, throttle point) from the driver\'s actual geometry. The residual is the driver\'s personal deviation from their machinery. Each phase is then z-scored across the field and summed. SC / VSC / pit / inaccurate laps are excluded. Minimum 100 mapped corners per driver.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion }}
      csvRows={result ? toCsvRows(result) : undefined}
      csvFilename={`corner-phase-skill-${season}.csv`}
      isLoading={isLoading}
      error={error}
      isEmpty={!isLoading && result?.length === 0}
      fanEmptyHint="Try another season."
      fanNotes={
        <div className="flex flex-col gap-2">
          <p>A corner is split into three parts: braking on the way in, the apex, and the exit. Each driver is compared with the other driver in the same car, so fast cars do not lift their drivers up the list.</p>
          <p>These are model estimates built from where drivers brake, the speed they keep and where they get back on the throttle. The teammate's level affects every number.</p>
          <p>Safety car, pit, rain and unreliable laps are left out. A driver needs at least 100 measured corners.</p>
        </div>
      }
    >
      {result && result.length > 0 && fan && <CornerPhaseFanView result={result} season={season} />}
      {result && result.length > 0 && !fan && (
        <section className="rounded-xl border border-border bg-white/[0.015] p-4 sm:p-5">
          <h2 className="text-sm font-semibold tracking-tight mb-1">
            Corner-phase skill · {season} season
          </h2>
          <p className="text-xs text-muted mb-3">
            Negative z-score = faster than field average (car effect removed). Ranked by Skill Index (lower = faster).
          </p>
          <RankedTable rows={result} columns={columns} isRowHighlighted={r => isFavourite(r.driver_id)} />
          {result.some(r => r.corner_skill_index === null) && (
            <p className="text-xs text-muted mt-2">— = not measured; a driver without a Skill Index is listed last and not ranked.</p>
          )}
        </section>
      )}
    </FeaturePage>
  )
}
