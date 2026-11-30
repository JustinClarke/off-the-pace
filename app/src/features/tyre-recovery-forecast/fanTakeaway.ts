// Fan headline for the recovery page: which tyre picked its pace back up most often on past worn-tyre laps. This is a
// frequency from past stints, not a forecast for any one driver. Pure; see fanTakeaway.test.ts.
import { fmtCount, joinNames, pickLeader, plural } from '../../ui/fan'
import { compoundName } from '../tyre-cliff-survival/fanCompounds'
import type { RecoveryRow } from './queries'

/** A tyre with fewer judged worn-tyre laps than this is shown, but cannot lead the headline. */
export const MIN_LAPS = 500

/** Tyres within this many percentage points of each other are not separated: the page says such gaps mean little. */
export const CLOSE_POINTS = 5

/** The three dry tyre names in use today; older names stay in the all-seasons data. */
const MAIN = ['SOFT', 'MEDIUM', 'HARD']

/** A tyre with at least one judged lap, so a rate to show. */
export type RatedRow = RecoveryRow & { recovery_rate_pct: number }
export const isRated = (r: RecoveryRow): r is RatedRow => r.recovery_rate_pct !== null

/** The page's recovery rate as the whole percent Fan view shows, so ties match what the reader sees. */
export const wholePct = (r: RatedRow) => Math.round(r.recovery_rate_pct)

/** "MEDIUM" -> "Mediums". */
export const tyres = (compound: string) => `${compoundName(compound)}s`

export interface RecoveryTakeaway {
  headline: string
  detail: string
  thin: boolean
}

export function recoveryTakeaway(all: RecoveryRow[]): RecoveryTakeaway {
  const rows = all.filter(isRated)
  const enough = (r: RecoveryRow) => r.judged_laps >= MIN_LAPS
  const out = pickLeader(rows, wholePct, { better: 'higher', eligible: enough })
  const caveat = 'Any quicker lap counts, however small, so this is a low bar.'

  if (out.kind === 'empty') {
    return { headline: 'There are no worn-tyre laps to compare yet.', detail: '', thin: false }
  }
  if (out.kind === 'thin') {
    return {
      headline: `Too few worn-tyre laps to name a tyre. ${tyres(out.best.compound)} look highest so far, at ${wholePct(out.best)}%.`,
      detail: `Based on ${plural(out.best.judged_laps, 'lap')}. ${caveat}`,
      thin: true,
    }
  }

  const leaders = out.kind === 'tie' ? out.tied : [out.leader]
  const best = wholePct(leaders[0])
  const judged = rows.filter(enough)
  const low = Math.min(...judged.map(wholePct))
  const spread = best - low
  const close = judged.length > 1 && spread > 0 && spread <= CLOSE_POINTS
  const headline = close
    ? `No tyre clearly stands out: pace picked back up on ${low}% to ${best}% of worn-tyre laps.`
    : out.kind === 'tie'
      ? `${joinNames(leaders.map((r) => tyres(r.compound)))} picked their pace back up equally often: ${best}% of worn-tyre laps.`
      : out.kind === 'single'
      ? `Only ${tyres(leaders[0].compound)} have enough laps to judge: pace picked back up on ${best}% of them.`
      : `${tyres(leaders[0].compound)} were the most likely to pick their pace back up: ${best}% of worn-tyre laps.`

  const notes: string[] = []
  if (close) notes.push(`${joinNames(leaders.map((r) => tyres(r.compound)))} are highest, at ${best}%.`)
  // A tyre in today's range, when the leader is one of the retired names.
  if (!leaders.some((r) => MAIN.includes(r.compound))) {
    const main = pickLeader(rows.filter((r) => MAIN.includes(r.compound)), wholePct, { better: 'higher', eligible: enough })
    if (main.kind === 'tie') {
      notes.push(`Of Soft, Medium and Hard, ${joinNames(main.tied.map((r) => tyres(r.compound)))} are highest, at ${wholePct(main.tied[0])}%.`)
    } else if (main.kind === 'clear' || main.kind === 'single') {
      notes.push(`Of Soft, Medium and Hard, ${tyres(main.leader.compound)} are highest, at ${wholePct(main.leader)}%.`)
    }
  }
  for (const r of rows.filter((x) => !enough(x) && wholePct(x) >= best)) {
    notes.push(
      `${tyres(r.compound)} show ${wholePct(r)}%, but from only ${fmtCount(r.judged_laps)} laps: too few to rank them first.`,
    )
  }
  notes.push(
    judged.length < 2
      ? caveat
      : spread === 0
      ? 'Any quicker lap counts, and every tyre with enough laps comes out the same.'
      : `Any quicker lap counts, and the tyres with enough laps are within ${plural(spread, 'percentage point')} of each other.`,
  )

  return { headline, detail: notes.join(' '), thin: false }
}
