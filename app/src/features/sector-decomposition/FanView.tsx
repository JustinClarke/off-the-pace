// Fan view of the sector page: pick a driver, read which sector cost the most, then compare everyone sector by
// sector (this replaces the Engineer table).
import {
  ChoiceChips, FanEmpty, FanSection, InfoDisclosure, RankedBars, Takeaway, fasterSlower, plural, signTone,
  useDriverNames, type BarItem, type Stat,
} from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { SectorDecompositionResult } from './transform'
import {
  TIE_S, driverSectors, fanSectorDriver, fewLaps, maxLaps, sectorDrivers, sectorRowsOf, sectorTakeaway,
  type SectorNo,
} from './fanTakeaway'

type SectorTab = 'S1' | 'S2' | 'S3'

interface Props {
  result: SectorDecompositionResult
  circuit: string
  picked: string
  onDriver: (code: string) => void
  tab: SectorTab
  onTab: (tab: SectorTab) => void
}

export default function SectorFanView({ result, circuit, picked, onDriver, tab, onTab }: Props) {
  const names = useDriverNames()
  const { favourite, isFavourite } = useFavouriteDriver()
  const drivers = sectorDrivers(result)
  const driver = fanSectorDriver(picked, favourite, drivers)
  if (!driver) return <FanEmpty title="No sector times for this race" hint="Pick another race from the list above." />

  const name = names.full(driver)
  const raceMax = maxLaps(result)
  const mine = driverSectors(result, driver)
  const t = sectorTakeaway(mine, name, raceMax)

  const stats: Stat[] = mine.map(({ sector, row }) => ({
    label: `Sector ${sector}`,
    value: Math.abs(row.avg_pace_delta_s) <= TIE_S ? 'level' : `${Math.abs(row.avg_pace_delta_s).toFixed(2)}s`,
    tone: signTone(row.avg_pace_delta_s, 'lower', TIE_S),
    hint: Math.abs(row.avg_pace_delta_s) <= TIE_S ? 'same as typical' : `${row.avg_pace_delta_s > 0 ? 'slower' : 'faster'} a lap`,
  }))

  const sector = Number(tab.slice(1)) as SectorNo
  const items: BarItem[] = sectorRowsOf(result, sector).map((r) => ({
    id: r.driver_id,
    label: names.full(r.driver_id),
    sublabel: plural(r.lap_count, 'lap'),
    value: r.avg_pace_delta_s,
    valueLabel: fasterSlower(r.avg_pace_delta_s),
    tone: signTone(r.avg_pace_delta_s, 'lower', TIE_S),
    highlight: isFavourite(r.driver_id),
    unranked: fewLaps(r.lap_count, raceMax),
  }))

  return (
    <div className="flex flex-col gap-6">
      <label className="flex min-w-0 flex-col gap-1.5 text-[12px] font-medium text-muted sm:max-w-xs">
        Driver
        <select
          value={driver}
          onChange={(e) => onDriver(e.target.value)}
          className="w-full cursor-pointer border border-border bg-surface pr-3 text-[rgb(var(--color-text))] focus:outline-none focus:ring-1 focus:ring-accent"
        >
          {[...drivers].sort((a, b) => names.full(a).localeCompare(names.full(b))).map((d) => (
            <option key={d} value={d}>{isFavourite(d) ? '★ ' : ''}{names.full(d)}</option>
          ))}
        </select>
      </label>

      <Takeaway
        eyebrow={`The short answer · ${circuit}`}
        headline={t.headline}
        detail={t.detail}
        thin={t.thin}
        stats={stats}
      />

      <FanSection
        title="Everyone, sector by sector"
        subtitle="Seconds a lap against the field's typical time in that sector. Bar to the left = faster, to the right = slower."
        action={
          <ChoiceChips<SectorTab>
            label="Sector"
            value={tab}
            options={[{ value: 'S1', label: 'Sector 1' }, { value: 'S2', label: 'Sector 2' }, { value: 'S3', label: 'Sector 3' }]}
            onChange={onTab}
          />
        }
      >
        {items.length > 0
          ? (
            <RankedBars
              items={items}
              label={`Drivers ranked by pace in sector ${sector}, fastest first`}
              scale="diverging"
              ends={['faster', 'slower']}
              unrankedTitle="Far fewer laps than the rest, so not ranked"
            />
          )
          : <p className="text-[14px] text-muted">No driver has enough timed laps in this sector.</p>}
      </FanSection>

      <InfoDisclosure label="About these numbers">
        <ul className="flex list-disc flex-col gap-2 pl-4">
          <li>Each lap is timed in three sectors. A figure here is the driver's average sector time against the middle time of the whole field over the same few laps.</li>
          <li>It includes everything that affects the time: the car, tyres, fuel, traffic and the driver. It is not a measure of the driver alone.</li>
          <li>The model also splits each sector into car-and-conditions and driver parts, by sharing each lap's figures out in proportion to sector time. That split is an estimate; Engineer view shows it.</li>
          <li>A driver needs at least 3 timed laps in a sector to appear. Drivers with under half as many laps as the best-covered driver are listed separately, with no place.</li>
          <li>These are averages, so one very slow lap (a pit visit or a mistake) can move them.</li>
        </ul>
      </InfoDisclosure>
    </div>
  )
}
