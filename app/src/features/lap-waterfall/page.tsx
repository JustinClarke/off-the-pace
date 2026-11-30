import { useProvenance } from '../../data/provenance'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import { favouriteChipClass } from '../../ui/favourite'
import { FavouriteMark } from '../../ui/FavouriteMark'
import FeaturePage from '../../ui/layout/FeaturePage'
import LapWaterfallChart from './LapWaterfallChart'
import { fanDefaultRace, useIsFan } from '../../ui/fan'
import LapWaterfallFanView, { WHOLE_SEASON } from './FanView'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { useRaceOptions } from '../shared/useRaceOptions'
import { transform, toCsvRows } from './transform'
import type { WaterfallResult } from './transform'
import type { LapResidualRow } from './queries'
import './queries'

export default function LapWaterfallPage() {
  const prov = useProvenance()
  const { season, raceId, setRaceId } = useFilters()
  const { raceOptions, isLoading: racesLoading } = useRaceOptions(season)
  const { favourite, isFavourite } = useFavouriteDriver()
  const filterKey = `${season}-${raceId}`
  const [searchParams] = useSearchParams()
  // A card link can preselect the driver with ?driver=LEC (AX-03); anything else is ignored.
  const [selectedDriver, setSelectedDriver] = useState<string | null>(() => {
    const d = searchParams.get('driver')
    return d && /^[A-Z]{3}$/.test(d) ? d : null
  })
  const [lastFilterKey, setLastFilterKey] = useState(filterKey)
  if (filterKey !== lastFilterKey) {
    setSelectedDriver(null)
    setLastFilterKey(filterKey)
  }

  // raceId from FilterContext is number | null convert to the string key format
  const urlRaceKey = raceId !== null ? `${season}_${raceId}` : null
  // Fan view opens on the season's latest race unless a race or "all races" was chosen. Never written to the URL.
  const fan = useIsFan()
  const [wholeSeasonFor, setWholeSeasonFor] = useState<number | null>(null)
  const wholeSeason = fan && urlRaceKey === null && wholeSeasonFor === season
  const raceKey = wholeSeason ? null : fanDefaultRace(urlRaceKey ?? '', raceOptions, fan) || null

  const { data, isLoading, error } = useQuery<LapResidualRow[]>(
    'lap-waterfall.race',
    { season, raceId: raceKey },
    { enabled: !fan || !racesLoading }
  )

  function pickFanRace(value: string) {
    setWholeSeasonFor(value === WHOLE_SEASON ? season : null)
    setRaceId(value === WHOLE_SEASON ? null : Number(value.split('_')[1]))
  }

  const results: WaterfallResult[] = data ? data.map(transform) : []
  // Explicit pick (or ?driver=) wins; else your driver when they raced here; else the first row. Never written to the URL.
  const favouriteHere = favourite && results.some(r => r.driverId === favourite) ? favourite : null
  const activeDriver = selectedDriver ?? favouriteHere ?? results[0]?.driverId ?? null
  const activeResult = results.find(r => r.driverId === activeDriver) ?? results[0]
  const csvRows = results.length ? toCsvRows(results) : undefined
  const drivers = results.map(r => r.driverId)

  const contextLabel = raceKey
    ? `Race ${raceKey}`
    : `${season} season average`

  return (
    <FeaturePage
      title="Lap Time Decomposition"
      hook="Five causes, one lap time. The additive identity breaks every lap into fuel, compound, constructor, dirty air, and driver skill, and checks that the sum closes."
      badges={[
        {
          label: 'What It Means',
          content: 'See an estimate of how much of a driver\'s pace advantage comes from the car vs their own skill averaged across a race or whole season.',
        },
        {
          label: 'Why It Matters',
          content: 'The decomposition is an OLS causal model enforced by a CI-checked additive invariant on every lap in the warehouse. The closure badge verifies the identity holds in the browser a live integrity check, not a claim.',
        },
        {
          label: "How It's Calculated",
          content: 'Source: fct_lap_residuals (partitioned by season). SC and major-outlier laps excluded. Each bar = mean component across clean laps. Closure gap = Σ five identity terms − pace_delta_s (total_explained_s + driver_skill). Track noise is shown as a diagnostic and is not summed.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion, nObs: activeResult?.nLaps }}
      csvRows={csvRows}
      csvFilename={`lap-waterfall-${season}${raceKey ? `-${raceKey}` : ''}.csv`}
      isLoading={isLoading || (fan && racesLoading)}
      error={error}
      isEmpty={!fan && results.length === 0}
      fanNotes={
        <div className="flex flex-col gap-2">
          <p>A model's estimate of how an average lap breaks down into fuel, tyres, car, dirty air and driver, for one race or a whole season.</p>
          <p>It cannot measure how much is the car and how much is the driver. The split depends on the model, so read it as an estimate.</p>
          <p>The parts are checked to add up to the lap's gap against the field's typical pace. Safety car laps and major one-off slow laps are left out, and track noise is shown but not added in.</p>
        </div>
      }
    >
      {fan && (
        <LapWaterfallFanView
          results={results}
          result={activeResult}
          season={season}
          raceKey={raceKey}
          raceOptions={raceOptions}
          onRace={pickFanRace}
          onDriver={setSelectedDriver}
        />
      )}
      {results.length > 0 && !fan && (
        <div className="flex flex-col gap-4">
          {/* Context label */}
          <p className="text-xs text-muted">
            Showing <span className="text-[rgb(var(--color-text))]">{contextLabel}</span>
          </p>
          <label className="flex items-center gap-2 text-xs text-muted">
            Race
            <select
              aria-label="Race"
              value={raceKey ?? ''}
              onChange={e => {
                const round = e.target.value ? Number(e.target.value.split('_')[1]) : null
                setRaceId(round)
              }}
              className="bg-surface border border-border rounded px-2 py-1 text-xs font-mono text-[rgb(var(--color-text))] focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
            >
              <option value="">Season average</option>
              {raceOptions.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>

          {/* Driver selector compact, wrapping */}
          {drivers.length > 1 && (
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
              {drivers.map(d => (
                <button
                  key={d}
                  onClick={() => setSelectedDriver(d)}
                  data-favourite={isFavourite(d) ? 'true' : undefined}
                  className={`text-xs px-2 py-0.5 rounded border transition-colors font-mono ${favouriteChipClass(isFavourite(d))} ${
                    d === activeDriver
                      ? 'border-accent text-accent bg-accent/10'
                      : 'border-border text-muted hover:border-accent/40 hover:text-[rgb(var(--color-text))]'
                  }`}
                >
                  <FavouriteMark show={isFavourite(d)} className="mr-1" />{d}
                </button>
              ))}
            </div>
          )}

          <LapWaterfallChart results={results} selectedDriver={activeDriver} />
        </div>
      )}
    </FeaturePage>
  )
}
