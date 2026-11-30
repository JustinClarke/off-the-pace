// Fan headline and picks for the team x circuit page. Pure; see fanTakeaway.test.ts.
//
// Sign: `avg_interaction_s` is the team's pace at the circuit against its own season form, in seconds a lap;
// negative = quicker than usual. Fan view flips it into a "gain" so that positive = better.
import { fmtSeconds, joinNames, pickLeader, plural, rankBy } from '../../ui/fan'
import { possessive, shortCircuit } from '../driver-circuit-affinity/circuitNames'
import type { CircuitInteractionRow } from './queries'

/** The query only returns team-circuit pairs with at least this many races (HAVING >= 2). */
export const MIN_RACES = 2
/** Gains within this of the best one are called level (seconds a lap). */
export const TIE_S = 0.01
/** How many tracks each side of the picture shows. */
export const PER_SIDE = 5

export const gain = (r: CircuitInteractionRow) => -r.avg_interaction_s
/** True when a gain still reads as non-zero at 2 decimals. */
const shows = (v: number) => Number(Math.abs(v).toFixed(2)) > 0

/** "mexico_city_grand_prix" -> "Mexico City Grand Prix". */
export function eventName(circuitKey: string): string {
  return circuitKey.split('_').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
}

/** A venue can appear twice for one team under two event names. Those rows get the event name to tell them apart. */
export function repeatedVenue(r: CircuitInteractionRow, teamRows: readonly CircuitInteractionRow[]): boolean {
  return teamRows.filter((o) => o.circuit_name === r.circuit_name).length > 1
}

export function trackLabel(r: CircuitInteractionRow, teamRows: readonly CircuitInteractionRow[]): string {
  const venue = shortCircuit(r.circuit_name)
  return repeatedVenue(r, teamRows) ? `${venue} (${eventName(r.circuit_key)})` : venue
}

/** Picked team if present, else the team holding the single largest advantage in the data. */
export function defaultTeam(rows: readonly CircuitInteractionRow[], picked: string): string | null {
  if (picked && rows.some((r) => r.constructor_id === picked)) return picked
  const eligible = rows.filter((r) => r.n_races >= MIN_RACES)
  return rankBy(eligible.length ? eligible : rows, gain, 'higher')[0]?.constructor_id ?? null
}

/** Up to five tracks quicker than usual and up to five slower, best first. A track never counts on both sides. */
export function bestAndWorst(rows: readonly CircuitInteractionRow[]): { best: CircuitInteractionRow[]; worst: CircuitInteractionRow[] } {
  const ranked = rankBy(rows, gain, 'higher')
  const best = ranked.filter((r) => gain(r) > 0 && shows(gain(r))).slice(0, PER_SIDE)
  const worst = ranked.filter((r) => gain(r) < 0 && shows(gain(r))).slice(-PER_SIDE)
  return { best, worst }
}

export interface TeamTrackTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const CAVEAT = 'An estimate against the team’s own season form, pulled toward zero when there are few earlier visits.'

/** `rows` are one team's tracks; `team` is its display name. */
export function teamTrackTakeaway(rows: readonly CircuitInteractionRow[], team: string): TeamTrackTakeaway {
  const out = pickLeader(rows, gain, { better: 'higher', tieWithin: TIE_S, eligible: (r) => r.n_races >= MIN_RACES })
  if (out.kind === 'empty') {
    return { headline: `There are no tracks to compare for ${team} yet.`, detail: `A track needs at least ${MIN_RACES} races.`, thin: false }
  }
  if (out.kind === 'thin') {
    return {
      headline: `${team} has not raced at any track often enough to name a strongest one.`,
      detail: `A track needs at least ${MIN_RACES} races. ${CAVEAT}`,
      thin: true,
    }
  }
  if (out.kind === 'single') {
    return {
      headline: `Only one track has enough races for ${team}, so there is no strongest track to name yet.`,
      detail: `${trackLabel(out.leader, rows)} is the only one, from ${plural(out.leader.n_races, 'race')}. ${CAVEAT}`,
      thin: true,
    }
  }
  const lead = out.kind === 'tie' ? out.tied[0] : out.leader
  if (gain(lead) <= 0 || !shows(gain(lead))) {
    return { headline: `${team} has no track that stands out as better than its usual form.`, detail: CAVEAT, thin: false }
  }
  if (out.kind === 'tie') {
    return {
      headline: `${possessive(team)} strongest tracks are ${joinNames(out.tied.map((r) => trackLabel(r, rows)))}: too close to separate.`,
      detail: `Each is about ${fmtSeconds(gain(lead))} a lap quicker than the team's usual form. ${CAVEAT}`,
      thin: false,
    }
  }
  return {
    headline: `${possessive(team)} strongest track is ${trackLabel(lead, rows)}.`,
    detail: `About ${fmtSeconds(gain(lead))} a lap quicker there than the team's usual form, across ${plural(lead.n_races, 'race')}. ${CAVEAT}`,
    thin: false,
  }
}
