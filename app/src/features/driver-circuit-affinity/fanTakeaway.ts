// Fan headline and picks for the circuit affinity page. Pure; see fanTakeaway.test.ts.
//
// Sign: `affinity_vs_driver_mean_s` is the driver's gap to the teammate at the circuit minus their own average gap,
// in seconds a lap; negative = better than usual. Fan view flips it into a "gain" so that positive = better.
import { fmtSeconds, joinNames, pickLeader, rankBy } from '../../ui/fan'
import { possessive, shortCircuit } from './circuitNames'
import type { CircuitAffinityRow } from './queries'

/** The query only returns driver-circuit pairs with at least this many visits (n_obs >= 2). */
export const MIN_VISITS = 2
/** Gains within this of the best one are called level (seconds a lap). */
export const TIE_S = 0.01
/** How many tracks each side of the picture shows. */
export const PER_SIDE = 5

export const gain = (r: CircuitAffinityRow) => -r.affinity_vs_driver_mean_s
/** True when a gain still reads as non-zero at 2 decimals. */
const shows = (v: number) => Number(Math.abs(v).toFixed(2)) > 0

/** The driver holding the single biggest better-than-usual figure in the data. */
export function strongestDriver(rows: readonly CircuitAffinityRow[]): string | null {
  const eligible = rows.filter((r) => r.n_obs >= MIN_VISITS)
  return rankBy(eligible.length ? eligible : rows, gain, 'higher')[0]?.driver_id ?? null
}

/** Picked driver if present, else the favourite if present, else the strongest single affinity. */
export function defaultDriver(rows: readonly CircuitAffinityRow[], picked: string, favourite: string | null): string | null {
  const has = (id: string) => rows.some((r) => r.driver_id === id)
  if (picked && has(picked)) return picked
  if (favourite && has(favourite)) return favourite
  return strongestDriver(rows)
}

/** Up to five tracks better than usual and up to five worse, best first. A track never counts on both sides. */
export function bestAndWorst(rows: readonly CircuitAffinityRow[]): { best: CircuitAffinityRow[]; worst: CircuitAffinityRow[] } {
  const ranked = rankBy(rows, gain, 'higher')
  const best = ranked.filter((r) => gain(r) > 0 && shows(gain(r))).slice(0, PER_SIDE)
  const worst = ranked.filter((r) => gain(r) < 0 && shows(gain(r))).slice(-PER_SIDE)
  return { best, worst }
}

export interface AffinityTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const CAVEAT = 'An estimate measured against their teammate in the same car, and pulled toward zero for tracks with few visits.'

/** `rows` are one driver's tracks; `who` is the driver's display name. */
export function affinityTakeaway(rows: readonly CircuitAffinityRow[], who: string): AffinityTakeaway {
  const out = pickLeader(rows, gain, { better: 'higher', tieWithin: TIE_S, eligible: (r) => r.n_obs >= MIN_VISITS })
  if (out.kind === 'empty') {
    return { headline: `There are no tracks to compare for ${who} yet.`, detail: `A track needs at least ${MIN_VISITS} visits.`, thin: false }
  }
  if (out.kind === 'thin') {
    return {
      headline: `${who} has not visited any track often enough to name a best one.`,
      detail: `A track needs at least ${MIN_VISITS} visits. ${CAVEAT}`,
      thin: true,
    }
  }
  if (out.kind === 'single') {
    return {
      headline: `Only one track has enough visits for ${who}, so there is no best track to name yet.`,
      detail: `${shortCircuit(out.leader.circuit_name)} is the only one, from ${out.leader.n_obs} visits. ${CAVEAT}`,
      thin: true,
    }
  }
  const lead = out.kind === 'tie' ? out.tied[0] : out.leader
  if (gain(lead) <= 0 || !shows(gain(lead))) {
    return {
      headline: `${who} has no track that stands out as better than their usual form.`,
      detail: CAVEAT,
      thin: false,
    }
  }
  if (out.kind === 'tie') {
    return {
      headline: `${possessive(who)} best tracks are ${joinNames(out.tied.map((r) => shortCircuit(r.circuit_name)))}: too close to separate, about ${fmtSeconds(gain(lead))} a lap better than usual.`,
      detail: CAVEAT,
      thin: false,
    }
  }
  return {
    headline: `${possessive(who)} best track is ${shortCircuit(lead.circuit_name)}: about ${fmtSeconds(gain(lead))} a lap better than their own usual form.`,
    detail: `Based on ${lead.n_obs} visits. ${CAVEAT}`,
    thin: false,
  }
}
