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
import type { FieldPaceRow } from './queries'
import { FanEmpty, fanDefaultRace, useIsFan } from '../../ui/fan'
import FieldPaceFanView from './FanView'
import { useDropStaleRace } from '../shared/useDropStaleRace'

export default function FieldPaceCurvePage() {
  const prov = useProvenance()
  const { season } = useFilters()
  const [searchParams, setSearchParams] = useSearchParams()
  const raceId = searchParams.get('race') ?? ''

  useDropStaleRace(season, setSearchParams)

  const { raceOptions, isLoading: racesLoading } = useRaceOptions(season)

  // Fan view opens on the season's latest race (not written to the URL); Engineer view keeps the explicit choice.
  const fan = useIsFan()
  const effectiveRace = fanDefaultRace(raceId, raceOptions, fan)

  const { data, isLoading, error } = useQuery<FieldPaceRow[]>(
    'field-pace.race',
    { season, raceId: effectiveRace || '' }
  )

  const result = data ? transform(data) : null

  const circuitLabel = raceId
    ? raceOptions.find(r => r.value === raceId)?.label ?? raceId
    : null

  function fmtTime(s: number) {
    const min = Math.floor(s / 60)
    const sec = (s % 60).toFixed(3)
    return min > 0 ? `${min}:${sec.padStart(6, '0')}` : `${Number(sec).toFixed(3)}s`
  }

  return (
    <FeaturePage
      title="Field Pace Curve"
      hook="What did the entire field actually lap in each lap of the race? The smoothed field average captures the combined effect of fuel load, tyre age, and track evolution the living baseline every driver is measured against."
      badges={[
        {
          label: 'What It Means',
          content: 'The smoothed trimmed-mean lap time of all cars on track per lap. Safety car periods and pit entry/exit laps are filtered out from the eligible set.',
        },
        {
          label: "How It's Calculated",
          content: 'The shaded band shows the gap between the smoothed curve (a 5-lap rolling average) and the raw trimmed mean. Wide band = high spread or few cars in that lap window.',
        },
        {
          label: 'Why It Matters',
          content: 'This curve is the reference baseline for the seven-term decomposition. Separating it out lets you see when the race was "fast" and when incidents, strategy, or track limits pulled the field slower.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion }}
      csvRows={data ? toCsvRows(data) : undefined}
      csvFilename={`field-pace-${effectiveRace || season}.csv`}
      isLoading={isLoading || (fan && racesLoading)}
      error={error}
      // A race with no rows is reported below the picker: the page-level empty state would hide it.
      isEmpty={fan && !racesLoading && !raceOptions.length}
      fanNotes={
        <div className="flex flex-col gap-2">
          <p>The line is the typical lap time of the whole field on each lap, with fuel weight and tyre type taken out and the fastest and slowest tenth of times dropped. Laps going into or out of the pits are meant to be left out, and safety car laps are not drawn.</p>
          <p>Each point is smoothed over neighbouring laps. Where only a few lap times are usable the figure is less steady, and the thinnest laps are left blank.</p>
          <p>This line is the yardstick drivers are measured against in the site's lap time breakdown. It shows when the race itself was quick, and when incidents, strategy or track limits slowed everyone down.</p>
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
        <p className="text-sm text-muted py-8 text-center">Select a race to view the field pace curve.</p>
      )}

      {result && effectiveRace && result.points.length === 0 && (fan
        ? <FanEmpty title="No lap times to show for this race" hint="Pick another race from the list above." />
        : <p className="text-sm text-muted py-8 text-center">No field pace data is published for this race. Select another race above.</p>
      )}
      {result && fan && effectiveRace && result.points.length > 0 && <FieldPaceFanView season={season} raceId={effectiveRace} />}
      {result && !fan && raceId && result.points.length > 0 && (
        <div className="flex flex-col gap-6">
          {circuitLabel && (
            <p className="text-xs text-muted uppercase tracking-wider font-mono">
              {circuitLabel} · {season}
              {result.hasLowSample && (
                <span className="ml-2 text-amber-400/80">· some laps low-sample</span>
              )}
            </p>
          )}
          <section className="rounded-xl border border-border bg-white/[0.015] p-4 sm:p-5">
            <h2 className="text-sm font-semibold tracking-tight mb-1">Field pace</h2>
            <p className="text-xs text-muted/70 mb-3">
              Smoothed trimmed mean · ribbon = gap to raw mean · lower is faster
            </p>
            {result.minPace === null ? (
              <p className="text-sm text-muted py-4">No field pace value was measured on any lap of this race.</p>
            ) : (
              <LineWithCIRibbon
                data={result.points}
                xLabel="lap"
                yLabel="lap time"
                seriesLabel="smoothed"
                secondaryLabel="raw mean"
                color="#60a5fa"
                secondaryColor="#94a3b8"
                yFormatter={fmtTime}
                height={300}
              />
            )}
            {result.minPace !== null && result.missingLaps > 0 && (
              <p className="mt-2 text-xs text-muted">
                {result.missingLaps} {result.missingLaps === 1 ? 'lap has' : 'laps have'} no smoothed value (shown as a gap, not as zero).
              </p>
            )}
          </section>
        </div>
      )}
    </FeaturePage>
  )
}
