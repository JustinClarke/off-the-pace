// Data-derived takeaways for Fan view. Pages never hard-code a winner: they hand their rows to pickLeader and
// write the sentence from the outcome, covering every kind (empty, thin, tie, single, clear). Pure; unit tested.
import { isNum } from './format'

export type Better = 'lower' | 'higher'

export interface LeaderOptions<T> {
  /** Which direction wins: 'lower' for lap-time style numbers (negative = faster), 'higher' for scores. */
  better: Better
  /** Values within this distance of the best count as a tie (same unit as the value). Default 0. */
  tieWithin?: number
  /** Rows failing this (too few races, low confidence) cannot lead. They are counted in `excluded`. */
  eligible?: (row: T) => boolean
}

export type LeaderOutcome<T> =
  /** No rows with a usable value. */
  | { kind: 'empty'; excluded: number }
  /** Rows exist, but none passed `eligible` (thin samples only). `best` is the best of the ineligible rows. */
  | { kind: 'thin'; best: T; excluded: number }
  /** Exactly one eligible row. */
  | { kind: 'single'; leader: T; excluded: number }
  /** Two or more rows share the best value within `tieWithin`. `tied` is in rank order. */
  | { kind: 'tie'; tied: T[]; excluded: number }
  /** A clear leader; `margin` is the absolute gap to the runner-up (always >= 0). */
  | { kind: 'clear'; leader: T; runnerUp: T; margin: number; excluded: number }

/** Rank rows best-first by `value`, ignoring rows whose value is missing or not finite. Stable. */
export function rankBy<T>(rows: readonly T[], value: (row: T) => number | null | undefined, better: Better): T[] {
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .filter((x): x is { row: T; i: number; v: number } => isNum(x.v))
    .sort((a, b) => (better === 'lower' ? a.v - b.v : b.v - a.v) || a.i - b.i)
    .map((x) => x.row)
}

/** Who leads, and how clearly. Never throws; handles missing values, thin samples and ties. */
export function pickLeader<T>(
  rows: readonly T[],
  value: (row: T) => number | null | undefined,
  opts: LeaderOptions<T>,
): LeaderOutcome<T> {
  const ranked = rankBy(rows, value, opts.better)
  const eligible = opts.eligible ? ranked.filter(opts.eligible) : ranked
  const excluded = ranked.length - eligible.length
  if (!ranked.length) return { kind: 'empty', excluded: 0 }
  if (!eligible.length) return { kind: 'thin', best: ranked[0], excluded }
  if (eligible.length === 1) return { kind: 'single', leader: eligible[0], excluded }
  const tol = Math.max(0, opts.tieWithin ?? 0)
  const best = value(eligible[0]) as number
  const tied = eligible.filter((r) => Math.abs((value(r) as number) - best) <= tol)
  if (tied.length > 1) return { kind: 'tie', tied, excluded }
  const margin = Math.abs((value(eligible[1]) as number) - best)
  return { kind: 'clear', leader: eligible[0], runnerUp: eligible[1], margin, excluded }
}

/** Share of rows that pass a test, as 0..1; null when there are no rows. */
export function shareOf<T>(rows: readonly T[], test: (row: T) => boolean): number | null {
  if (!rows.length) return null
  return rows.filter(test).length / rows.length
}

/**
 * Fan view never lands on an empty "select a race" box: with no race chosen, use the latest race of the season.
 * Engineer view (fan = false) keeps its explicit choice. The URL is not written, so deep links behave as before.
 */
export function fanDefaultRace(raceId: string, options: readonly { value: string }[], fan: boolean): string {
  if (raceId || !fan || !options.length) return raceId
  return options[options.length - 1].value
}
