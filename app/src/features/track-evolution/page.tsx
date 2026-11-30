import { useProvenance } from '../../data/provenance'
import { useSearchParams } from 'react-router-dom'
import FeaturePage from '../../ui/layout/FeaturePage'
import { LineWithCIRibbon } from '../../ui/charts'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { useRaceOptions } from '../shared/useRaceOptions'
import { transform, toCsvRows } from './transform'
import './queries'
import type { TrackEvolutionRow } from './queries'
import { fanDefaultRace, useIsFan } from '../../ui/fan'
import TrackEvolutionFanView from './FanView'
import { useDropStaleRace } from '../shared/useDropStaleRace'

export default function TrackEvolutionPage() {
  const prov = useProvenance()
  const { season } = useFilters()
  const [searchParams, setSearchParams] = useSearchParams()
  const raceId = searchParams.get('race') ?? ''

  useDropStaleRace(season, setSearchParams)

  const { raceOptions, isLoading: racesLoading } = useRaceOptions(season)

  // Fan view opens on the season's latest race (not written to the URL); Engineer view keeps the explicit choice.
  const fan = useIsFan()
  const effectiveRace = fanDefaultRace(raceId, raceOptions, fan)

  const { data, isLoading, error } = useQuery<TrackEvolutionRow[]>(
    'track-evolution.race',
    { season, raceId: effectiveRace || '' }
  )

  const result = data ? transform(data) : null

  const circuitLabel = raceId
    ? raceOptions.find(r => r.value === raceId)?.label ?? raceId
    : null

  return (
    <FeaturePage
      title="Track Evolution"
      hook="How does field pace change over a race? A linear pace trend and an ambient drift are extracted lap by lap from the field baseline."
      badges={[
        {
          label: 'What It Means',
          content: 'The pace trend is the fitted straight-line change in fuel- and compound-corrected field pace over the race, relative to the race mean. Positive means slower than the race mean, negative faster. It is usually read as rubber build, but it is not a direct measurement of rubber.',
        },
        {
          label: 'Why It Matters',
          content: 'Track temperature changes over the race window. The ambient component is the pace residual that tracks track temperature (fitted on track temperature only).',
        },
        {
          label: "How It's Calculated",
          content: 'One slope per race, fitted to the field baseline and capped at zero. Where a race has too few laps for a slope, the trend is not measured and the chart shows a gap. Laps flagged wet are marked; laps with no weather reading are neither wet nor dry.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion }}
      csvRows={data ? toCsvRows(data) : undefined}
      csvFilename={`track-evolution-${effectiveRace || season}.csv`}
      isLoading={isLoading || (fan && racesLoading)}
      error={error}
      isEmpty={(fan && !racesLoading && !raceOptions.length) || (!isLoading && !!effectiveRace && result?.rubberPoints.length === 0)}
      fanNotes={
        <div className="flex flex-col gap-2">
          <p>The main line is the steady change in lap times across the whole field during one race, after taking out fuel weight and tyre type. Above zero means slower than the race average, below zero faster. It is usually read as rubber building up on the track, but it does not measure rubber directly.</p>
          <p>A second line shows the part of the remaining change that moves with track temperature.</p>
          <p>There is one straight line per race, and it is never allowed to point slower. Where there are too few laps, nothing is shown. Wet laps are noted, and a lap with no weather reading is counted as neither wet nor dry.</p>
        </div>
      }
      fanEmptyHint="Try another race or season. Some races have too few clean laps."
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
        <p className="text-sm text-muted py-8 text-center">Select a race to view track evolution.</p>
      )}

      {result && fan && effectiveRace && result.rubberPoints.length > 0 && <TrackEvolutionFanView result={result} />}
      {result && !fan && raceId && result.rubberPoints.length > 0 && (
        <div className="flex flex-col gap-6">
          {circuitLabel && (
            <p className="text-xs text-muted uppercase tracking-wider font-mono">
              {circuitLabel} · {season}
              {result.hasRain && (
                <span className="ml-2 text-blue-400">· rain recorded</span>
              )}
            </p>
          )}
          <section className="rounded-xl border border-border bg-white/[0.015] p-4 sm:p-5">
            <h2 className="text-sm font-semibold tracking-tight mb-1">Pace trend over the race</h2>
            <p className="text-xs text-muted/70 mb-3">
              Linear pace trend vs the race mean (s). Positive = slower than the race mean, usually
              early in the race; negative = faster, usually late. Blank where not measured.
            </p>
            <LineWithCIRibbon
              data={result.rubberPoints}
              xLabel="lap"
              yLabel="pace vs race mean (s)"
              seriesLabel="pace trend"
              secondaryLabel="ambient"
              color="#34d399"
              secondaryColor="#fbbf24"
              yFormatter={v => (typeof v === 'number' && Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(3)}s` : '')}
              height={280}
            />
          </section>
        </div>
      )}
    </FeaturePage>
  )
}
