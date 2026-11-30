import { useProvenance } from '../../data/provenance'
import { useEffect, useState, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useFavouriteDriver, pickDriver } from '../../state/favouriteDriver'
import FeaturePage from '../../ui/layout/FeaturePage'
import { Waterfall } from '../../ui/charts'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { useRaceOptions } from '../shared/useRaceOptions'
import { transform, toCsvRows } from './transform'
import { FanEmpty, fanDefaultRace, useDriverNames, useIsFan } from '../../ui/fan'
import RaceLostFanView from './FanView'
import { fanRaceDriver } from './fanTakeaway'
import type { FinishRow, WinnerGapRow } from './fanQueries'
import './fanQueries'
import './queries'
import type { RaceLostRow } from './queries'
import { useDropStaleRace } from '../shared/useDropStaleRace'

export default function RaceLostPage() {
  const prov = useProvenance()
  const { season } = useFilters()
  const { favourite } = useFavouriteDriver()
  const [searchParams, setSearchParams] = useSearchParams()
  const raceId = searchParams.get('race') ?? ''
  // A card link can preselect the driver with ?driver=LEC (AX-03); anything else is ignored.
  const [pickedDriver, setDriverId] = useState<string>(() => {
    const d = searchParams.get('driver') ?? ''
    return /^[A-Z]{3}$/.test(d) ? d : ''
  })

  useDropStaleRace(season, setSearchParams)

  // A new season also resets the choices made within the old one.
  const prevSeason = useRef(season)
  useEffect(() => {
    if (prevSeason.current === season) return
    prevSeason.current = season
    setDriverId('')
  }, [season])

  // Reset the driver when the race changes, not on mount, so a linked driver survives load.
  const prevRace = useRef(raceId)
  useEffect(() => {
    if (prevRace.current === raceId) return
    prevRace.current = raceId
    setDriverId('')
  }, [raceId])

  const { raceOptions, isLoading: racesLoading } = useRaceOptions(season)
  // Fan view opens on the season's latest race; Engineer view keeps the explicit choice. Never written to the URL.
  const fan = useIsFan()
  const names = useDriverNames()
  const effectiveRace = fanDefaultRace(raceId, raceOptions, fan)

  const { data: driverList, isLoading: driversLoading } = useQuery<{ driver_id: string }[]>(
    'race-lost.drivers',
    { season, raceId: effectiveRace || '' }
  )

  const { data: finishData, isLoading: finishLoading } = useQuery<FinishRow[]>(
    'race-lost.fan-finish',
    { season, raceId: effectiveRace },
    { enabled: fan && !!effectiveRace }
  )
  const finish = finishData ?? []

  // Explicit pick (or ?driver=) wins; else your driver when they raced here. Never written to the URL.
  // Fan view then falls back to the runner-up, so it never opens without a driver.
  const available = (driverList ?? []).map(d => d.driver_id)
  const driverId = fan
    ? fanRaceDriver({ picked: pickedDriver, favourite, available, finish, finishPending: finishLoading })
    : pickDriver(pickedDriver, favourite, available, '') ?? ''

  const { data, isLoading, error } = useQuery<RaceLostRow[]>(
    'race-lost.driver',
    { season, raceId: effectiveRace || '', driverId: driverId || '' }
  )
  const { data: gapData, isLoading: gapLoading } = useQuery<WinnerGapRow[]>(
    'race-lost.fan-winner-gap',
    { season, raceId: effectiveRace, driverId },
    { enabled: fan && !!effectiveRace && !!driverId }
  )

  const row = data?.[0] ?? null
  const result = row && driverId ? transform(row) : null
  const circuitLabel = effectiveRace
    ? raceOptions.find(r => r.value === effectiveRace)?.label ?? effectiveRace
    : null
  const fanLoading = fan && (racesLoading || driversLoading || finishLoading || gapLoading)
  // Fan view lists drivers by name, in finishing order.
  const place = (code: string) => finish.find(f => f.driver_id === code)?.finish_position ?? 99
  const driverOptions = fan
    ? [...(driverList ?? [])].sort((a, b) => place(a.driver_id) - place(b.driver_id))
    : driverList ?? []

  return (
    <FeaturePage
      title="How the Race Was Lost"
      hook="Select a race and driver to see the cumulative race-time contribution of every pace component fuel, tyres, car, dirty air, and driver skill summed across all classified laps."
      badges={[
        {
          label: 'What It Means',
          content: 'Each bar shows the total seconds gained (negative) or lost (positive) from that factor vs the per-lap field median, cumulated across the entire race. Driver Skill is the residual after removing all physics components.',
        },
        {
          label: 'Why It Matters',
          content: 'A per-lap average hides compounding effects. If a driver ran in dirty air for 20 consecutive laps, the cumulative tax can dwarf their skill advantage. This view indicates which factor mattered most in the race result especially useful for mid-field battles.',
        },
        {
          label: "How It's Calculated",
          content: 'The 7-term lap decomposition identity (fuel + compound + rubber + ambient + constructor + dirty_air + skill) is summed across all non-SC, non-outlier laps for the selected driver. All terms are vs the smoothed per-lap field trimmed mean.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion }}
      csvRows={row && driverId ? toCsvRows(driverId, row) : undefined}
      csvFilename={`race-lost-${effectiveRace}-${driverId}.csv`}
      isLoading={isLoading || fanLoading}
      error={error}
      isEmpty={!isLoading && !!raceId && !!driverId && !row}
      fanNotes={
        <div className="flex flex-col gap-2">
          <p>A model's estimate of where a driver's race time went: fuel, tyres, car, dirty air, driver and track noise, in seconds.</p>
          <p>Where possible the page compares the driver with the race winner, lap for lap. The driver's own totals are measured against the field's typical pace each lap, where "driver" is what is left after the other parts are taken out.</p>
          <p>Safety car laps and major one-off slow laps are left out. Small per-lap effects add up over a race. This shows which part is largest in the model, not what settled the result.</p>
        </div>
      }
      fanEmptyHint="Try another race or driver."
    >
      {/* Controls */}
      <div className="flex flex-wrap gap-6 mb-6">
        <div className="flex flex-col gap-1">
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

        {effectiveRace && (
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-muted uppercase tracking-wider">Driver</label>
            <select
              value={driverId}
              onChange={e => setDriverId(e.target.value)}
              disabled={driversLoading || !effectiveRace}
              className="bg-surface border border-border rounded px-3 py-1.5 text-sm font-mono
                         text-[rgb(var(--color-text))] focus:outline-none focus:ring-1 focus:ring-accent
                         disabled:opacity-40 cursor-pointer min-w-[160px]"
            >
              <option value="">  select a driver  </option>
              {driverOptions.map(d => (
                <option key={d.driver_id} value={d.driver_id}>{favourite === d.driver_id ? '★ ' : ''}{fan ? names.full(d.driver_id) : d.driver_id}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!fan && !raceId && (
        <p className="text-sm text-muted py-8 text-center">Select a race to begin.</p>
      )}
      {!fan && raceId && !driverId && (
        <p className="text-sm text-muted py-8 text-center">Select a driver to view their race decomposition.</p>
      )}

      {fan && !result && <FanEmpty hint="Pick another race from the list above." />}
      {result && fan && (
        <RaceLostFanView
          driverId={driverId}
          result={result}
          finish={finish}
          gap={gapData?.[0] ?? null}
          circuit={circuitLabel ? `${circuitLabel}, ${season}` : String(season)}
        />
      )}
      {result && !fan && (
        <div className="flex flex-col gap-4">
          {circuitLabel && (
            <p className="text-xs text-muted uppercase tracking-wider font-mono">
              {driverId} · {circuitLabel} · {season} · {result.nLaps} laps
            </p>
          )}
          <section className="rounded-xl border border-border bg-white/[0.015] p-4 sm:p-5">
            <h2 className="text-sm font-semibold tracking-tight mb-1">
              Race-total pace component contributions
            </h2>
            <p className="text-xs text-muted mb-4">
              Negative = gained time vs field median. Summed across all classified laps.
            </p>
            <Waterfall
              bars={result.bars}
              closureGap={result.closureGap}
              yLabel="Cumulative seconds vs field"
            />
          </section>
        </div>
      )}
    </FeaturePage>
  )
}
