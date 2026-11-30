import { useProvenance } from '../../data/provenance'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import FeaturePage from '../../ui/layout/FeaturePage'
import PitStrategyGanttChart from './PitStrategyGanttChart'
import { useIsFan } from '../../ui/fan'
import PitStrategyFanView from './FanView'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { useRaceOptions } from '../shared/useRaceOptions'
import { transform, toCsvRows } from './transform'
import { TryChips } from '../shared/tryChips'
import { latestOption, pickChips } from '../shared/tryOptions'
import './queries'
import type { PitGanttRow, RaceSummaryRow } from './queries'
import { useDropStaleRace } from '../shared/useDropStaleRace'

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

export default function PitStrategyPage() {
  const prov = useProvenance()
  const fan = useIsFan()
  const { season } = useFilters()
  const [searchParams, setSearchParams] = useSearchParams()

  const urlRaceId = searchParams.get('race_id') ?? ''

  const setParam = (key: string, value: string) =>
    setSearchParams(p => { value ? p.set(key, value) : p.delete(key); return p }, { replace: true })

  useDropStaleRace(season, setSearchParams, 'race_id')

  const { raceOptions, isLoading: optsLoading } = useRaceOptions(season)
  // An explicit ?race_id wins; otherwise open on the season's most recent race (not written to the URL).
  const raceId = urlRaceId || latestOption(raceOptions)
  const chips = useMemo(() => pickChips(raceOptions, 3, String(season)), [raceOptions, season])

  const ready = Boolean(raceId)

  const { data: ganttRows, isLoading: ganttLoading, error } = useQuery<PitGanttRow[]>(
    'pit-strategy.gantt',
    { race_id: raceId, season },
    { enabled: ready }
  )

  const { data: summaryRows } = useQuery<RaceSummaryRow[]>(
    'pit-strategy.race-summary',
    { race_id: raceId, season },
    { enabled: ready }
  )

  const result = useMemo(() => {
    if (!ganttRows?.length) return null
    // No recorded race length (no valid lap): the axis then ends at the last stint, not at a made-up lap count.
    const totalLaps = summaryRows?.[0]?.total_laps ?? 0
    return transform(ganttRows, totalLaps)
  }, [ganttRows, summaryRows])

  const csvFilename = raceId
    ? `pit-strategy-${raceId}-${season}.csv`
    : `pit-strategy-${season}.csv`

  return (
    <FeaturePage
      title="Pit Strategy Gantt + Decision Grader"
      hook="Every stint in the race, laid out by lap. Bar colour = compound. Border colour = decision quality: did the team pit at the right time, or leave their driver on crumbling rubber?"
      badges={[
        {
          label: 'What It Means',
          content: 'Each horizontal bar is one tyre stint. Wider bars mean longer stints. A red border means the team overran the optimal window the car was on tyres past their peak. A dashed line inside the bar marks the cliff onset lap.',
        },
        {
          label: 'Why It Matters',
          content: 'A stint that overruns the cliff can cost several seconds per lap across multiple laps. The opportunity cost column shows the total time surrendered making this chart a direct measure of strategy quality.',
        },
        {
          label: "How It's Calculated",
          content: 'Sources: fct_stint_features (stint metadata + tyre management), int_pit_strategy_value (optimal window, overrun, opportunity cost), fct_lap_residuals (absolute lap numbers). The optimal pit lap minimises total race time given the degradation model and undercut threat window.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{
        dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion,
      }}
      csvRows={result ? toCsvRows(result) : undefined}
      csvFilename={csvFilename}
      isLoading={(ganttLoading && ready) || (fan && !ready && optsLoading)}
      error={error}
      isEmpty={ready && result?.stints.length === 0}
      fanEmptyHint="We have no tyre record for this race yet. Try another one."
      fanNotes={
        <div className="flex flex-col gap-2">
          <p>Each bar is one set of tyres: the longer the bar, the longer the driver stayed on that set.</p>
          <p>
            A red outline means the model thinks the driver stayed out past the best moment to stop, on tyres past their best.
            That can cost several seconds a lap over many laps. A dashed line marks where tyre grip is estimated to start
            falling away sharply.
          </p>
          <p>
            Built from each driver's recorded tyre runs and lap numbers. The suggested stop lap is the one the model says gives
            the lowest total race time, allowing for tyre wear and the threat of a rival stopping first. These judgements are
            estimates.
          </p>
        </div>
      }
    >
      <TryChips chips={chips} value={raceId} onSelect={v => setParam('race_id', v)} />
      <div className="flex flex-wrap gap-4 mb-6">
        <Select
          label="Race"
          value={raceId}
          onChange={v => setParam('race_id', v)}
          options={raceOptions}
          disabled={optsLoading}
        />
      </div>

      {!ready && !fan && (
        <p className="text-sm text-muted py-6">Select a race above to see the strategy Gantt.</p>
      )}
      {!ready && fan && (
        <p className="text-[15px] text-muted">There are no races to show for this season yet.</p>
      )}
      {result && fan && <PitStrategyFanView result={result} raceId={raceId} />}
      {result && !fan && <PitStrategyGanttChart result={result} />}
    </FeaturePage>
  )
}
