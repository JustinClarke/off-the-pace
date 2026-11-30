// Fan views of the hidden-performance page. Single drives: answer, then the biggest shortfalls as cards.
// Whole season: answer, then a bar per driver. All figures are finishing places.
import {
  FanSection, InfoDisclosure, RankedBars, Takeaway, plural, teamName, useDriverNames, type BarItem,
} from '../../ui/fan'
import { constructorColor } from '../../ui/compound'
import { FAVOURITE_COLOR } from '../../ui/favourite'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { HiddenPerformanceEntry, SeasonEntry } from './transform'
import {
  MIN_SEASON_RACES, hiddenRaceTakeaway, hiddenSeasonTakeaway, onePlace, shortDrives, shortSeasons, usualSentence,
  wholePlaces, type ShortDrive,
} from './fanTakeaway'

const TOP_DRIVES = 10

function DriveCards({ drives, car, name }: { drives: ShortDrive[]; car: string; name: (code: string) => string }) {
  const { isFavourite } = useFavouriteDriver()
  return (
    <ol aria-label="Drives that fell furthest short of the model" className="grid gap-3 sm:grid-cols-2">
      {drives.map((d, i) => {
        const fav = isFavourite(d.driver)
        return (
          <li
            key={`${d.driver}-${i}`}
            data-highlight={fav || undefined}
            className={`relative overflow-hidden rounded-xl border bg-[rgb(var(--color-bg))] py-3 pl-5 pr-4 ${fav ? 'border-[rgb(var(--color-favourite))]' : 'border-border'}`}
          >
            <span aria-hidden className="absolute inset-y-0 left-0 w-1.5" style={{ backgroundColor: constructorColor(d.team ?? '') }} />
            <p className="flex items-baseline gap-2">
              <span className="text-[13px] font-semibold tabular-nums text-muted">{i + 1}</span>
              <span className="flex min-w-0 items-center gap-1 text-[16px] font-semibold leading-snug text-[rgb(var(--color-text))]">
                {fav && <span aria-label="Your driver" style={{ color: FAVOURITE_COLOR }}>★</span>}
                <span>{name(d.driver)}</span>
              </span>
            </p>
            <p className="text-[12px] text-muted">{d.race}{d.team ? ` · ${teamName(d.team)}` : ''}</p>
            <dl className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <dt className="text-[12px] text-muted">Model, in the {car}</dt>
                <dd className="text-xl font-bold tabular-nums text-[rgb(var(--color-text))]">P{d.predicted}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-muted">Real finish</dt>
                <dd className="text-xl font-bold tabular-nums text-[rgb(var(--color-text))]">P{d.actual}</dd>
              </div>
            </dl>
            <p className="mt-2 text-[14px] leading-snug text-muted">
              {wholePlaces(d.delta)} lower than the model. {usualSentence(d)}
              {d.finishPosSe != null && ` Model place: give or take ${onePlace(d.finishPosSe)}.`}
            </p>
          </li>
        )
      })}
    </ol>
  )
}

function About({ car }: { car: string }) {
  return (
    <InfoDisclosure label="About these numbers">
      <div className="flex flex-col gap-2">
        <p>
          Model places come from recombining each driver's lap pace with the {car} and re-ordering everyone by average
          pace, with fuel taken into account. Real places come from the race result, in the driver's own car.
        </p>
        <p>
          "What is usual for the team" is the average gap between model and real places for that team's drivers across the
          races shown. Because of this, the ranking mostly shows who fell further short than their own team-mates.
        </p>
        <p>
          The model only sees pace, so a crash, a breakdown, damage, a penalty or a strategy call can all show up here.
          Drivers with no finishing place and very short runs are left out, as are scenarios with too little data.
        </p>
        <p>
          The model's finishing place is uncertain, more so for some drives than others. Even in a driver's own car it
          usually differs from the real result. Treat this as a reason to rewatch, not a ruling.
        </p>
      </div>
    </InfoDisclosure>
  )
}

export function HiddenRaceFanView({ data, season, constructorId }: { data: HiddenPerformanceEntry[]; season: number; constructorId: string }) {
  const names = useDriverNames()
  const car = teamName(constructorId)
  const t = hiddenRaceTakeaway(data, { car: `${season} ${car}` }, names.full)
  const drives = shortDrives(data)
  const top = drives.slice(0, TOP_DRIVES)

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={[
          { label: 'Drives compared', value: data.length.toLocaleString(), hint: 'one driver in one race' },
          { label: 'Fell short', value: drives.length.toLocaleString(), hint: "lower than the model, and than their team's usual" },
        ]}
      />
      {top.length > 0 && (
        <FanSection
          title="Drives worth a second look"
          subtitle={`The ${plural(top.length, 'drive')} furthest short of the model, compared with what is usual for the driver's team. P1 is first place; a bigger number is a lower finish.`}
        >
          <DriveCards drives={top} car={car} name={names.full} />
        </FanSection>
      )}
      <About car={`${season} ${car}`} />
    </div>
  )
}

export function HiddenSeasonFanView({ data, season, constructorId }: { data: SeasonEntry[]; season: number; constructorId: string }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const car = `${season} ${teamName(constructorId)}`
  const t = hiddenSeasonTakeaway(data, { season }, names.full)
  const rows = shortSeasons(data)

  const items: BarItem[] = rows.map((r) => ({
    id: `${r.driver}-${r.team ?? ''}`,
    label: names.full(r.driver),
    sublabel: `${r.team ? `${teamName(r.team)} · ` : ''}${plural(r.nRaces, 'race')}`,
    value: -r.meanAdjustedDelta,
    valueLabel: onePlace(r.meanAdjustedDelta),
    color: constructorColor(r.team ?? ''),
    highlight: isFavourite(r.driver),
    unranked: r.nRaces < MIN_SEASON_RACES,
  }))

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={[
          { label: 'Drivers compared', value: data.length, hint: `with the ${car} as the yardstick` },
          { label: 'Fell short', value: rows.length, hint: 'more than is usual for their team' },
        ]}
      />
      {rows.length > 0 && (
        <FanSection
          title="Who kept falling short over the season"
          subtitle="Average finishing places a race further short of the model than is usual for the team. Longer bar = further short."
        >
          <RankedBars
            items={items}
            label="Drivers ranked by average places short of the model"
            scale="zero"
            unrankedTitle={`Too few races to rank (fewer than ${MIN_SEASON_RACES})`}
          />
        </FanSection>
      )}
      <About car={car} />
    </div>
  )
}
