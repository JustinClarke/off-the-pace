// Fan view of the equal-car track record: answer, the three best ranked estimates, then every ranked driver's gap to
// the best of them. Drivers with too few races are listed separately and never take a card or a rank.
import {
  FanSection, InfoDisclosure, Pill, RankedBars, Takeaway, fmtSeconds, ordinal, plural, teamName, useDriverNames,
  type BarItem,
} from '../../ui/fan'
import { constructorColor } from '../../ui/compound'
import { FAVOURITE_COLOR } from '../../ui/favourite'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { LeaderboardResult } from './transform'
import { MIN_RACES_TO_RANK, TIE_S, ghostStandingRows, ghostTakeaway, type GhostRow } from './fanTakeaway'

/** The gap to the best ranked figure, in words. */
function gapWords({ gapS }: GhostRow, isBest: boolean): string {
  if (isBest) return 'best figure'
  if (gapS < -TIE_S) return `${fmtSeconds(gapS)} better`
  return `+${fmtSeconds(Math.max(0, gapS))}`
}

function Podium({ rows, close, within, name }: { rows: GhostRow[]; close: boolean; within: string[]; name: (code: string) => string }) {
  const { isFavourite } = useFavouriteDriver()
  // When the data cannot separate them the cards carry no places.
  const List = close ? 'ul' : 'ol'
  return (
    <List aria-label="Three best estimates among ranked drivers" className="grid gap-2 sm:grid-cols-3 sm:gap-3">
      {rows.map((row, i) => {
        const e = row.entry
        return (
          <li
            key={e.driverId}
            className="relative flex items-center gap-3 overflow-hidden rounded-xl border border-border bg-[rgb(var(--color-bg))] py-3 pl-5 pr-4 sm:flex-col sm:items-start sm:gap-1"
          >
            <span aria-hidden className="absolute inset-y-0 left-0 w-1.5" style={{ backgroundColor: constructorColor(e.constructorId ?? '') }} />
            {!close && <span className="shrink-0 text-[13px] font-semibold text-muted">{ordinal(i + 1)}</span>}
            <span className="min-w-0 flex-1 sm:w-full">
              <span className="flex items-center gap-1 text-[16px] font-semibold leading-snug text-[rgb(var(--color-text))]">
                {isFavourite(e.driverId) && <span aria-label="Your driver" style={{ color: FAVOURITE_COLOR }}>★</span>}
                <span>{name(e.driverId)}</span>
              </span>
              <span className="block text-[12px] text-muted">
                {e.constructorId ? teamName(e.constructorId) : 'Team not listed'} · {plural(e.races, 'race')}
              </span>
              {close && within.includes(e.driverId) && <span className="mt-1 block"><Pill tone="warn">Can't be separated</Pill></span>}
            </span>
            <span className="shrink-0 text-right sm:text-left">
              <span className="block text-[15px] font-semibold tabular-nums text-[rgb(var(--color-text))]">{gapWords(row, i === 0)}</span>
              {i > 0 && <span className="block text-[12px] text-muted">a lap behind</span>}
            </span>
          </li>
        )
      })}
    </List>
  )
}

export default function GhostFanView({ result, noEstimate = 0 }: { result: LeaderboardResult; noEstimate?: number }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const t = ghostTakeaway(result.entries, { circuit: result.circuitName, era: result.eraLabel }, names.full)
  const rowsOf = ghostStandingRows(result.entries)
  const { ranked, unranked } = rowsOf
  const missing = noEstimate + rowsOf.noEstimate
  const best = (ranked[0] ?? unranked[0])?.entry.driverId

  const toItem = (row: GhostRow, isUnranked: boolean): BarItem => {
    const e = row.entry
    return {
      id: e.driverId,
      label: names.full(e.driverId),
      sublabel: `${e.constructorId ? `${teamName(e.constructorId)} · ` : ''}${plural(e.races, 'race')}`,
      value: Math.max(0, row.gapS),
      valueLabel: gapWords(row, e.driverId === best),
      color: constructorColor(e.constructorId ?? ''),
      highlight: isFavourite(e.driverId),
      unranked: isUnranked,
    }
  }
  const items = [...ranked.map((r) => toItem(r, false)), ...unranked.map((r) => toItem(r, true))]

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate="Estimate, not a verdict"
        thin={t.thin}
        stats={[
          { label: 'Ranked', value: ranked.length, hint: `${MIN_RACES_TO_RANK} or more races here, ${result.eraLabel}` },
          { label: 'Too few to rank', value: unranked.length + missing, hint: `fewer than ${MIN_RACES_TO_RANK} races here` },
        ]}
      />
      {ranked.length > 1 && (
        <FanSection
          title={`The ${ranked.length > 2 ? 'three' : 'two'} best estimates${t.close ? '' : ', in order'}`}
          subtitle={`${result.circuitName}, ${result.eraLabel}. Only drivers with ${MIN_RACES_TO_RANK} or more races here.${
            t.close ? " Marked drivers are inside the leader's likely range, so their order is not settled." : ''
          }`}
        >
          <Podium rows={ranked.slice(0, 3)} close={t.close} within={t.within} name={names.full} />
        </FanSection>
      )}
      <FanSection
        title="How far behind the best is everyone?"
        subtitle={
          ranked.length
            ? `Estimated seconds a lap behind the best figure among ranked drivers. Shorter bar = closer.`
            : 'Estimated seconds a lap behind the best figure shown. Shorter bar = closer.'
        }
      >
        <RankedBars
          items={items}
          label="Ranked drivers ordered by estimated gap to the best figure"
          scale="zero"
          unrankedTitle={`Too few races here to rank (fewer than ${MIN_RACES_TO_RANK})`}
        />
        {missing > 0 && (
          <p className="mt-3 text-[13px] text-muted">
            {plural(missing, 'driver')} with too little data {missing === 1 ? 'has' : 'have'} no estimate and {missing === 1 ? 'is' : 'are'} not drawn.
          </p>
        )}
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            This is a record over several seasons at one circuit within one rules era, not one race result. The car,
            fuel, tyres, track grip and weather are modelled out, and what is left is treated as the driver's part.
          </p>
          <p>
            Drivers with few races here are pulled toward their own average for the era. With fewer than{' '}
            {MIN_RACES_TO_RANK} they are listed separately and cannot be named as leader or take a top-three card, even
            when their figure is better. Each figure also has a likely range: when drivers fall inside the leader's
            range, the data cannot separate them.
          </p>
          <p>
            The "Min. races" picker hides drivers with fewer races. This is a statistical reconstruction, not a physics
            simulation.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
