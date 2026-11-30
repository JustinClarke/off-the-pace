import type { EraAffinityRow } from './queries'

type MeasuredRow = EraAffinityRow & {
  shrunk_affinity_s: number
  shrunk_affinity_se_s: number
  shrunk_affinity_ci_low_s: number
  shrunk_affinity_ci_high_s: number
}

// Below this confidence the posterior is prior-dominated (≈1 race at prior_weight=5).
// Rows under it are shown amber so a thin sample never reads as a hard result.
export const CONFIDENCE_FLOOR = 0.3

export interface LeaderboardEntry {
  rank: number
  driverId: string
  /** car-removed pace at this circuit-era, shrunk. negative = faster than field. */
  affinityS: number
  /** unshrunk observed mean (negative = faster). */
  rawAffinityS: number
  ciLowS: number
  ciHighS: number
  seS: number
  /** n_obs / (n_obs + 5) ∈ [0,1]. */
  confidence: number
  /** number of races backing the estimate (n_obs). */
  races: number
  /** distinct seasons observed within the era. */
  seasons: number
  /** affinityS − leader's affinityS, in seconds (≥ 0; the leader's gap is 0). */
  gapToLeaderS: number
  /** Primary constructor ID for this driver in this era. */
  constructorId: string
}

/** A driver on record here with no published estimate: listed, never ranked, no gap or range. */
export type NoEstimateEntry = Pick<
  LeaderboardEntry,
  'driverId' | 'rawAffinityS' | 'confidence' | 'races' | 'seasons' | 'constructorId'
>

/** One table row: a ranked estimate, or a driver with no estimate (null rank, pace, gap and range). */
export type LeaderboardRow = NoEstimateEntry & {
  rank: number | null
  affinityS: number | null
  gapToLeaderS: number | null
  ciLowS: number | null
  ciHighS: number | null
  seS: number | null
}

export interface LeaderboardResult {
  circuitId: string
  circuitName: string
  eraKey: string
  eraLabel: string
  /** Drivers with an estimate, ranked. */
  entries: LeaderboardEntry[]
  /** Drivers with no estimate, in the order the query returned them. */
  noEstimate: NoEstimateEntry[]
  /** total drivers before any min-races filtering (for provenance / empty state). */
  totalDrivers: number
}

/**
 * Build a ranked equal-car track-record leaderboard for one (circuit, era).
 * Rows are expected to already be a single (circuit, era) cohort; ranking and the
 * gap-to-leader are computed over exactly the rows passed in (so the caller can
 * pre-filter by a minimum race count and the leader is the fastest of the survivors).
 */
export function transform(rows: EraAffinityRow[]): LeaderboardResult | null {
  if (!rows.length) return null

  // A missing estimate must not enter the ranking: in arithmetic null reads as 0.
  const hasEstimate = (r: EraAffinityRow): r is MeasuredRow => Number.isFinite(r.shrunk_affinity_s)
  const sorted = rows.filter(hasEstimate).sort((a, b) => a.shrunk_affinity_s-b.shrunk_affinity_s)
  const leaderAffinity = sorted[0]?.shrunk_affinity_s ?? 0
  const first = rows[0]

  const driver = (r: EraAffinityRow): NoEstimateEntry => ({
    driverId: r.driver_id,
    rawAffinityS: r.raw_affinity_s,
    confidence: r.affinity_confidence,
    races: r.n_obs,
    seasons: r.seasons_observed_n,
    constructorId: r.constructor_id,
  })

  const entries: LeaderboardEntry[] = sorted.map((r, i) => ({
    ...driver(r),
    rank: i + 1,
    affinityS: r.shrunk_affinity_s,
    ciLowS: r.shrunk_affinity_ci_low_s,
    ciHighS: r.shrunk_affinity_ci_high_s,
    seS: r.shrunk_affinity_se_s,
    gapToLeaderS: r.shrunk_affinity_s-leaderAffinity,
  }))
  const noEstimate = rows.filter(r => !hasEstimate(r)).map(driver)

  return {
    circuitId: first.circuit_id,
    circuitName: first.circuit_name,
    eraKey: first.era_key,
    eraLabel: first.era_label,
    entries,
    noEstimate,
    totalDrivers: entries.length + noEstimate.length,
  }
}

/** Ranked rows first, then the drivers with no estimate. */
export function tableRows(result: LeaderboardResult): LeaderboardRow[] {
  return [
    ...result.entries,
    ...result.noEstimate.map(e => ({
      ...e, rank: null, affinityS: null, gapToLeaderS: null, ciLowS: null, ciHighS: null, seS: null,
    })),
  ]
}

const fix3 = (v: number | null) => (v !== null && Number.isFinite(v) ? v.toFixed(3) : '')

export function toCsvRows(result: LeaderboardResult): Record<string, unknown>[] {
  return tableRows(result).map(e => ({
    rank: e.rank ?? '',
    driver_id: e.driverId,
    circuit: result.circuitName,
    era: result.eraLabel,
    affinity_s: fix3(e.affinityS),
    raw_affinity_s: fix3(e.rawAffinityS),
    ci_low_s: fix3(e.ciLowS),
    ci_high_s: fix3(e.ciHighS),
    se_s: fix3(e.seS),
    gap_to_leader_s: fix3(e.gapToLeaderS),
    races: e.races,
    seasons: e.seasons,
    confidence: e.confidence.toFixed(3),
  }))
}
