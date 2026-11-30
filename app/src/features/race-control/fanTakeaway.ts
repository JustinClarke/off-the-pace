// Fan sentences for the Race Control page: the record of one race (counts of caution periods and laps), the pooled
// rates in words, and the venue figure, which stays labelled as context rather than a forecast. Contiguous caution
// laps of one kind count as one period (see transform.ts). Pure; see fanTakeaway.test.ts.
import { joinNames, plural } from '../../ui/fan'
import { ownDataWeightPhrase, type CautionKind, type HazardContext, type TimelineResult } from './transform'

export const FAN_KIND: Record<CautionKind, { one: string; many: string; title: string }> = {
  safety_car: { one: 'safety car period', many: 'safety car periods', title: 'Safety car' },
  vsc: { one: 'virtual safety car period', many: 'virtual safety car periods', title: 'Virtual safety car' },
  red_flag: { one: 'red flag period', many: 'red flag periods', title: 'Red flag' },
}

export function countByKind(result: TimelineResult): Record<CautionKind, number> {
  const n: Record<CautionKind, number> = { safety_car: 0, vsc: 0, red_flag: 0 }
  for (const s of result.segments) n[s.kind] += 1
  return n
}

export interface RaceControlTakeaway {
  headline: string
  detail: string
}

export function raceControlTakeaway(result: TimelineResult | null): RaceControlTakeaway {
  if (!result || !result.raceLaps) {
    return { headline: 'There is no lap-by-lap record for this race.', detail: 'Try another race.' }
  }
  const { raceLaps, cautionLaps, segments } = result
  if (!segments.length) {
    return {
      headline: `This race ran green all the way: no safety car, virtual safety car or red flag on any of its ${plural(raceLaps, 'lap')}.`,
      detail: 'Green means normal racing.',
    }
  }
  const n = countByKind(result)
  // Safety cars and virtual safety cars are always stated (including "no"); red flags only when there was one.
  const kinds: CautionKind[] = n.red_flag ? ['safety_car', 'vsc', 'red_flag'] : ['safety_car', 'vsc']
  const parts = kinds.map((k) => (n[k] ? `${n[k]} ${n[k] === 1 ? FAN_KIND[k].one : FAN_KIND[k].many}` : `no ${FAN_KIND[k].many}`))
  return {
    headline: `This race had ${joinNames(parts)}; ${cautionLaps} of ${plural(raceLaps, 'lap')} ${cautionLaps === 1 ? 'was' : 'were'} under caution.`,
    detail: 'Under caution the field has to slow down and gaps close up. Back-to-back caution laps of the same type are counted as one period.',
  }
}

export interface VenueNote {
  headline: string
  detail: string
  /** True when a number is shown (so the card carries the Estimate label). */
  measured: boolean
}

export function venueNote(hazard: HazardContext, season: number): VenueNote | null {
  const row = hazard.row
  if (!row) return null
  if (hazard.unmeasurable || row.any_hazard_per_lap_shrunk == null) {
    return {
      headline: 'There is no figure for this track yet.',
      detail: `The figure only uses earlier seasons, and ${
        season === 2018 ? '2018 is the first season in our data' : 'this track has no earlier season in our data'
      }. Blank means unknown, not zero.`,
      measured: false,
    }
  }
  const per100 = (row.any_hazard_per_lap_shrunk * 100).toFixed(1)
  const caveat = 'It is background, not a forecast for this race.'
  if (!row.prior_races_n) {
    return {
      headline: `About ${per100} caution periods start per 100 racing laps, the average across all tracks.`,
      detail: `This track has no earlier races in our data, so nothing here is its own. ${caveat}`,
      measured: true,
    }
  }
  return {
    headline: `About ${per100} caution periods start per 100 racing laps here, estimated from ${plural(row.prior_races_n, 'earlier race')}.`,
    detail: caveat,
    measured: true,
  }
}

/** The "how much of this is the track's own history" sentence for the venue disclosure. */
export function ownHistoryNote(hazard: HazardContext): string {
  const share = Math.round(hazard.ownDataWeight * 100)
  const phrase = ownDataWeightPhrase(hazard.ownDataWeight).replace('the all-circuits pooled rate', 'the average across all circuits')
  return `About ${share}% of the figure comes from this track's own history and the rest from the average of all tracks, ${phrase}.`
}
