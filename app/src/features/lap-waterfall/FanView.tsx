// Fan view of the lap split: pick a race and driver, read the answer, then the same waterfall with plain names.
import { Waterfall } from '../../ui/charts'
import {
  FanEmpty, FanSection, InfoDisclosure, Takeaway, fmtSignedSeconds, isNum, signTone, useDriverNames, type Stat,
} from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { WaterfallResult } from './transform'
import { TIE_S, chartBars, waterfallTakeaway } from './fanTakeaway'

/** Select value for "all races of the season" (Fan view only). */
export const WHOLE_SEASON = 'season'

interface Props {
  results: WaterfallResult[]
  result: WaterfallResult | undefined
  season: number
  raceKey: string | null
  raceOptions: { value: string; label: string }[]
  onRace: (value: string) => void
  onDriver: (code: string) => void
}

export default function LapWaterfallFanView({ results, result, season, raceKey, raceOptions, onRace, onDriver }: Props) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const raceName = raceKey ? raceOptions.find((o) => o.value === raceKey)?.label ?? 'This race' : null
  const where = raceName ? `${raceName}, ${season}` : `All ${season} races`
  const name = result ? names.full(result.driverId) : ''
  const t = waterfallTakeaway(result, name, where)
  const drivers = [...results].sort((a, b) => names.full(a.driverId).localeCompare(names.full(b.driverId)))
  const chart = chartBars(result?.bars ?? [])

  const part = (label: string, title: string): Stat | null => {
    const v = result?.bars.find((b) => b.label === label)?.value
    if (!isNum(v)) return null
    return {
      label: title,
      value: fmtSignedSeconds(v),
      tone: signTone(v, 'lower', TIE_S),
      hint: Math.abs(v) <= TIE_S ? 'no change to the lap' : v > 0 ? 'adds time to a lap' : 'takes time off a lap',
    }
  }
  const stats = [part('Constructor', 'Car'), part('Driver Skill', 'Driver'), part('Dirty Air', 'Dirty air')]
    .filter((s): s is Stat => s !== null)

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1.5 text-[12px] font-medium text-muted">
          Race
          <select
            value={raceKey ?? WHOLE_SEASON}
            onChange={(e) => onRace(e.target.value)}
            className="w-full cursor-pointer border border-border bg-surface pr-3 text-[rgb(var(--color-text))] focus:outline-none focus:ring-1 focus:ring-accent"
          >
            {raceOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            <option value={WHOLE_SEASON}>All races this season</option>
          </select>
        </label>
        {result && (
          <label className="flex min-w-0 flex-col gap-1.5 text-[12px] font-medium text-muted">
            Driver
            <select
              value={result.driverId}
              onChange={(e) => onDriver(e.target.value)}
              className="w-full cursor-pointer border border-border bg-surface pr-3 text-[rgb(var(--color-text))] focus:outline-none focus:ring-1 focus:ring-accent"
            >
              {drivers.map((d) => (
                <option key={d.driverId} value={d.driverId}>{isFavourite(d.driverId) ? '★ ' : ''}{names.full(d.driverId)}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {!result ? (
        <FanEmpty title="No laps to split for this race" hint="Pick another race from the list above." />
      ) : (
        <>
          <Takeaway headline={t.headline} detail={t.detail} estimate="Model split" thin={t.thin} stats={stats} />
          <FanSection
            title="Where an average lap's time goes"
            subtitle="Seconds a lap against the field's typical pace. A bar going up adds time (slower); going down saves time (faster). Track noise stands on its own and is not added in."
          >
            <Waterfall bars={chart.bars} yLabel="Seconds a lap" />
            {chart.coverage.map((line) => <p key={line} className="mt-2 text-[13px] text-muted">{line}</p>)}
          </FanSection>
        </>
      )}

      <InfoDisclosure label="About these numbers">
        <ul className="flex list-disc flex-col gap-2 pl-4">
          <li>This is a model's split of lap time, so treat every part as an estimate, not a measurement.</li>
          <li>The starting point is the field's typical pace on that lap, with fuel and tyre effects taken out. Track grip and temperature are already inside it.</li>
          <li>Fuel, tyres, car, dirty air and driver add up to the gap between the driver's lap and that starting point.</li>
          <li>The driver part is whatever the model cannot put down to the other four. Mistakes, traffic it does not capture and strategy can all end up there.</li>
          <li>Where the model has no car estimate (mostly very wet races) it counts the car as zero, so the car's pace ends up in the driver part.</li>
          <li>Track noise is lap-to-lap variation the model cannot explain. It is shown for information only.</li>
          <li>Only green-flag racing laps are used, and major one-off slow laps are left out. Figures are averages over the counted laps.</li>
          {result && result.nClosedLaps > 0 && result.nClosedLaps < result.nLaps && (
            <li>The five parts are averaged over the {result.nClosedLaps} of {result.nLaps} laps where all of them could be measured.</li>
          )}
          {result?.closureGap != null && Math.abs(result.closureGap) >= 1e-4 && (
            <li>Warning: the parts do not add up exactly for this selection (off by {fmtSignedSeconds(result.closureGap, 4)}).</li>
          )}
        </ul>
      </InfoDisclosure>
    </div>
  )
}
