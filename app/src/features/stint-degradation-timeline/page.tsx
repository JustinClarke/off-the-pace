import { useProvenance } from '../../data/provenance'
import { useSearchParams } from 'react-router-dom'
import FeaturePage from '../../ui/layout/FeaturePage'
import { LineWithCIRibbon } from '../../ui/charts'
import { fanDefaultRace, useIsFan } from '../../ui/fan'
import DegradationFanView from './FanView'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { useRaceOptions } from '../shared/useRaceOptions'
import { transform, toCsvRows } from './transform'
import { BORROWED_ESTIMATE_LABEL, CLIFF_ESTIMATE_LABEL, UNKNOWN_SOURCE_LABEL, formatOnsetRange } from '../shared/cliffEstimate'
import './queries'
import type { DegradationProfileRow } from './queries'
import { useDropStaleRace } from '../shared/useDropStaleRace'

const COMPOUND_COLOR: Record<string, string> = {
  SOFT: '#ef4444',
  MEDIUM: '#eab308',
  HARD: '#cbd5e1',
}

function getColor(compound: string) {
  return COMPOUND_COLOR[compound] ?? '#60a5fa'
}

const FAN_NOTES = (
  <div className="flex flex-col gap-2">
    <p>
      Tyres get slower the longer they stay on the car. The line shows how much slower, lap by lap, a tyre model expects
      each kind of tyre to get in the chosen race.
    </p>
    <p>
      A gentle slope means slow, steady wear. A sharp upturn is where the model expects the tyre cliff. Some tracks with
      rough surfaces, such as Bahrain and Abu Dhabi, show faster wear early in a stint.
    </p>
    <p>Safety car laps, wet laps and laps into and out of the pits are left out. All figures are estimates.</p>
  </div>
)

export default function StintDegradationTimelinePage() {
  const prov = useProvenance()
  const { season } = useFilters()
  const [searchParams, setSearchParams] = useSearchParams()
  const urlRaceId = searchParams.get('race') ?? ''
  const fan = useIsFan()

  useDropStaleRace(season, setSearchParams)

  const { raceOptions, isLoading: racesLoading } = useRaceOptions(season)
  // Fan view opens on the season's latest race (not written to the URL); Engineer view keeps the explicit choice.
  const raceId = fanDefaultRace(urlRaceId, raceOptions, fan)

  const { data, isLoading, error } = useQuery<DegradationProfileRow[]>(
    'degradation-timeline.profile',
    { season, raceId: raceId || '' }
  )

  const profiles = data ? transform(data) : null

  return (
    <FeaturePage
      title="Degradation Timeline"
      hook="How quickly does each compound wear through a stint? The timeline shows the cumulative pace penalty vs fresh rubber, averaged across all stints in the race with the spread revealing how differently drivers managed their tyres."
      badges={[
        {
          label: 'What It Means',
          content: 'Each line is the average expected pace loss (seconds per lap slower than a fresh tyre) as a stint progresses. The shaded band shows ±1 standard deviation across stints wider = more driver-to-driver variation in tyre management.',
        },
        {
          label: 'Why It Matters',
          content: 'The shape of the curve hints at cliff risk: a gradual slope suggests manageable degradation; a sudden upturn after the cliff onset is consistent with the model\'s predicted onset lap. Circuits with abrasive asphalt (Bahrain, Abu Dhabi) show steeper early curves.',
        },
        {
          label: "How It's Calculated",
          content: 'Cumulative degradation is summed from fct_cliff_prediction_features using the compound-specific wear gradient and cliff-severity parameters fitted per circuit per season. SC laps, wet laps, out-laps, and in-laps are excluded.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion }}
      csvRows={data ? toCsvRows(data) : undefined}
      csvFilename={`degradation-timeline-${raceId || season}.csv`}
      isLoading={isLoading || (fan && racesLoading)}
      error={error}
      isEmpty={!fan && !isLoading && !!raceId && profiles?.length === 0}
      fanNotes={FAN_NOTES}
    >
      <div className="flex flex-col gap-1 mb-6">
        <label className="text-xs font-medium text-muted uppercase tracking-wider">Race</label>
        <select
          value={raceId}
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
        <p className="text-sm text-muted py-8 text-center">Select a race to view degradation timelines.</p>
      )}

      {data && profiles && raceId && fan && <DegradationFanView key={raceId} rows={data} profiles={profiles} />}

      {!fan && profiles && raceId && profiles.length > 0 && (
        <div className="flex flex-col gap-6">
          {profiles.map(profile => (
            <section
              key={profile.compound}
              className="rounded-xl border border-border bg-white/[0.015] p-4 sm:p-5"
            >
              <div className="flex items-center gap-2 mb-1">
                <span
                  className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                  style={{ backgroundColor: getColor(profile.compound) }}
                />
                <h2 className="text-sm font-semibold tracking-tight">{profile.compound}</h2>
                {profile.cliffOnsetDisplay?.kind === 'measured' && (
                  <span className="text-xs text-muted/70">
                    · cliff onset ~{profile.cliffOnsetDisplay.lap} laps
                    {profile.cliffOnsetDisplay.borrowed && <span className="italic"> ({BORROWED_ESTIMATE_LABEL})</span>}
                    {profile.cliffOnsetDisplay.unknown && <span className="italic"> ({UNKNOWN_SOURCE_LABEL})</span>}
                  </span>
                )}
                {profile.cliffOnsetDisplay?.kind === 'estimate' && (
                  <span className="text-xs text-muted/70">
                    · cliff onset {profile.cliffOnsetDisplay.range ? `~${formatOnsetRange(profile.cliffOnsetDisplay.range)} ` : ''}
                    <span className="italic">({CLIFF_ESTIMATE_LABEL})</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-muted/70 mb-3">
                Cumulative pace loss vs fresh · ribbon = ±1 SD across stints · higher = slower
              </p>
              <LineWithCIRibbon
                data={profile.points}
                xLabel="lap in stint"
                yLabel="pace loss (s)"
                seriesLabel="avg degradation"
                color={getColor(profile.compound)}
                yFormatter={v => v.toFixed(2) + 's'}
                height={200}
              />
            </section>
          ))}
        </div>
      )}
    </FeaturePage>
  )
}
