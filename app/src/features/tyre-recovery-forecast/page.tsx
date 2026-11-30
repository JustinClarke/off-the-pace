import { useProvenance } from '../../data/provenance'
import FeaturePage from '../../ui/layout/FeaturePage'
import { RankedTable } from '../../ui/charts'
import type { RankedTableColumn } from '../../ui/charts'
import { useIsFan } from '../../ui/fan'
import RecoveryFanView from './FanView'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { pctRange, toCsvRows, unjudged } from './transform'
import './queries'
import type { RecoveryRow } from './queries'

const COMPOUND_COLOR: Record<string, string> = {
  SOFT: '#ef4444',
  MEDIUM: '#eab308',
  HARD: '#cbd5e1',
}

const columns: RankedTableColumn<RecoveryRow>[] = [
  {
    key: 'compound',
    header: 'Compound',
    align: 'left',
    render: (v) => {
      const s = v as string
      return (
        <span className="flex items-center gap-2">
          <span
            className="w-2 h-2 rounded-full flex-shrink-0"
            style={{ backgroundColor: COMPOUND_COLOR[s] ?? '#60a5fa' }}
          />
          {s}
        </span>
      )
    },
  },
  { key: 'post_cliff_laps', header: 'Post-cliff Laps', align: 'right' },
  { key: 'judged_laps', header: 'Judged Laps', align: 'right' },
  {
    key: 'recovery_rate_pct',
    header: 'Recovery Rate',
    align: 'right',
    render: (v) => (v === null ? '—' : `${(v as number).toFixed(1)}%`),
  },
  {
    key: 'avg_recovery_prob_pct',
    header: 'Avg Probability',
    align: 'right',
    render: (v) => `${(v as number).toFixed(1)}%`,
  },
  {
    key: 'avg_surface_bulk_ratio',
    header: 'Surface/Bulk',
    align: 'right',
    render: (v) => (v as number).toFixed(3),
  },
  {
    key: 'avg_thermal_s',
    header: 'Thermal (s)',
    align: 'right',
    render: (v) => `${(v as number).toFixed(3)}s`,
  },
]

export default function TyreRecoveryForecastPage() {
  const prov = useProvenance()
  const fan = useIsFan()
  const { data, isLoading, error } = useQuery<RecoveryRow[]>(
    'tyre-recovery-forecast.all',
    {}
  )
  const missed = unjudged(data ?? [])

  return (
    <FeaturePage
      title="Tyre Recovery Forecast"
      hook="After a tyre crosses the degradation cliff, does the pace come back? How often the next laps were quicker, beside a split of recent push load into surface and bulk wear."
      badges={[
        {
          label: 'What It Means',
          content: 'Recovery Rate is the share of judged post-cliff laps where the next two laps of the stint were, on average, quicker relative to the field than this one, by any margin. Laps with nothing to compare against are left out. Avg Probability is a fixed formula of the surface/bulk load balance and laps past the cliff, not a measured or fitted chance.',
        },
        {
          label: 'Why It Matters',
          content: 'The idea: a high surface share suggests a tyre that is thermally overloaded more than mechanically spent, which easing off might help; a low share suggests bulk wear. The recovery rate does not test this: it does not know whether the driver eased off.',
        },
        {
          label: "How It's Calculated",
          content: 'The surface/bulk ratio separates thermal (surface) and mechanical (bulk) components of the push load. Laps with a higher surface share have higher recovery probability. Thermal attribution in seconds is the surface share applied to the modelled tyre time loss: a split, not a measured recovery.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion }}
      csvRows={data ? toCsvRows(data) : undefined}
      csvFilename="tyre-recovery-forecast.csv"
      isLoading={isLoading}
      error={error}
      isEmpty={!isLoading && data?.length === 0}
      fanEmptyHint="We have no worn-tyre laps to compare yet."
      fanNotes={
        <div className="flex flex-col gap-2">
          <p>
            The main figure is the share of worn-tyre laps after which any pick-up in pace was seen, however small. Luck alone
            would often produce one. Only laps with a later lap to compare against are counted.
          </p>
          <p>
            The idea behind it: a tyre that is only overheated on the surface might come back if the driver eases off, while one
            worn deeper down probably will not. A second score estimates that from how hard the tyre was recently pushed. It is
            a fixed formula, not something fitted to results.
          </p>
          <p>These are estimates from past stints, not a forecast for any one driver.</p>
        </div>
      }
    >
      {data && data.length > 0 && fan && <RecoveryFanView rows={data} />}
      {data && data.length > 0 && !fan && (
        <div className="flex flex-col gap-6">
          <section className="rounded-xl border border-border bg-white/[0.015] p-4 sm:p-5">
            <h2 className="text-sm font-semibold tracking-tight mb-1">Post-cliff recovery by compound</h2>
            <p className="text-xs text-muted/70 mb-3">
              All seasons · dry compounds only · laps past cliff onset · rate over judged laps
            </p>
            <RankedTable rows={data} columns={columns} />
          </section>

          <div className="rounded-xl border border-border/50 bg-amber-500/5 border-amber-500/20 px-4 py-3">
            <p className="text-xs text-amber-300/80">
              <strong>Interpretation note:</strong> The {pctRange(data, 'recovery_rate_pct')} recovery
              rate counts a judged lap where the driver's next two laps were, on average, faster
              relative to the field than this one (the next lap alone when there is no second),
              however small the gain. Pure lap-to-lap noise would put it near 50%. A lap is judged only
              when it and the next lap of its stint both have a field-relative figure:{' '}
              {missed.laps.toLocaleString('en-GB')} of {missed.of.toLocaleString('en-GB')} post-cliff
              laps ({missed.pct}%), mostly the last lap of a stint, are left out rather than counted as
              no recovery. The Avg Probability
              ({pctRange(data, 'avg_recovery_prob_pct')}) is a fixed formula of the surface/bulk
              ratio and laps past the cliff, not a fitted estimate.
            </p>
          </div>
        </div>
      )}
    </FeaturePage>
  )
}
