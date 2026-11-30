// Fan headline for "How was the race lost?". Two shapes, both the model's split in seconds, positive = lost:
//  - against the winner, over the lap numbers both drivers have a full set of figures for (fanQueries.ts);
//  - against the field's typical pace over the whole race (the page's own totals), used for the winner or when
//    there is no lap to compare. Pure; see fanTakeaway.test.ts.
import { fmtSeconds, isNum, joinNames, ordinal, pickLeader, plural } from '../../ui/fan'
import type { RaceLostResult } from './transform'
import type { FinishRow, WinnerGapRow } from './fanQueries'

export type BucketKey = 'fuel' | 'tyres' | 'car' | 'air' | 'driver' | 'track'

export interface Bucket {
  key: BucketKey
  label: string
  value: number | null
  note?: string
}

export const BUCKET_LABEL: Record<BucketKey, string> = {
  fuel: 'Fuel', tyres: 'Tyres', car: 'Car', air: 'Dirty air', driver: 'Driver', track: 'Track noise',
}

const SUBJECT: Record<BucketKey, string> = {
  fuel: 'fuel load', tyres: 'the tyres', car: 'the car', air: 'dirty air', driver: 'the driver part', track: 'track noise',
}

const FROM_LABEL: Record<string, BucketKey> = {
  Fuel: 'fuel', Compound: 'tyres', Constructor: 'car', 'Dirty Air': 'air', 'Driver Skill': 'driver', 'Track Noise': 'track',
}

/** Race totals read to one decimal; values closer than this read the same. */
export const TIE_S = 0.05

export function fieldBuckets(result: RaceLostResult): Bucket[] {
  return result.bars.flatMap((b) => {
    const key = FROM_LABEL[b.label]
    return key ? [{ key, label: BUCKET_LABEL[key], value: b.value, note: b.note }] : []
  })
}

export function gapBuckets(gap: WinnerGapRow): Bucket[] {
  const values: [BucketKey, number | null][] = [
    ['fuel', gap.fuel_s], ['tyres', gap.compound_s], ['car', gap.constructor_s], ['air', gap.dirty_air_s], ['driver', gap.skill_s],
  ]
  return values.map(([key, value]) => ({ key, label: BUCKET_LABEL[key], value }))
}

/**
 * Fan view's driver: an explicit pick that raced here, else your driver, else the runner-up, else the first listed.
 * Returns '' while the finishing order is still loading and nothing else decides it.
 */
export function fanRaceDriver(opts: {
  picked: string
  favourite: string | null
  available: readonly string[]
  finish: readonly FinishRow[]
  finishPending: boolean
}): string {
  const { picked, favourite, available, finish, finishPending } = opts
  if (!available.length) return ''
  if (picked && available.includes(picked)) return picked
  if (favourite && available.includes(favourite)) return favourite
  if (finishPending) return ''
  const second = finish.find((r) => r.finish_position === 2)?.driver_id
  return second && available.includes(second) ? second : available[0]
}

export interface RaceLostTakeaway {
  headline: string
  detail: string
  thin: boolean
  /** Which comparison the headline (and so the main chart) rests on. */
  view: 'empty' | 'gap' | 'field'
}

export interface RaceLostInput {
  name: string
  result: RaceLostResult
  /** null when there is no comparison: the driver won, or no lap numbers are shared */
  gap: WinnerGapRow | null
  winnerName: string | null
  isWinner: boolean
  finish?: FinishRow
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const secs = (v: number) => fmtSeconds(v, 1)

export function finishText(finish: FinishRow | undefined): string {
  if (!finish) return ''
  if (finish.is_classified === false) return 'not classified'
  return finish.finish_position ? ordinal(finish.finish_position) : ''
}

/** A gap resting on less than half of the winner's counted laps is a hint, not an answer. */
export function isThinGap(gap: WinnerGapRow): boolean {
  return gap.n_shared < gap.winner_laps / 2
}

export function raceLostTakeaway({ name, result, gap, winnerName, isWinner, finish }: RaceLostInput): RaceLostTakeaway {
  const field = fieldBuckets(result).filter((b) => b.key !== 'track')
  if (result.nLaps <= 0 || !field.some((b) => isNum(b.value))) {
    return { headline: `There are no counted laps for ${name} in this race.`, detail: 'Try another driver or race.', thin: false, view: 'empty' }
  }

  if (!isWinner && gap && gap.n_shared > 0 && isNum(gap.gap_s)) {
    return gapTakeaway(name, winnerName ?? 'the winner', gap, gap.gap_s, finish)
  }

  const lead = isWinner ? `${name} won. ` : ''
  const why = isWinner
    ? 'There is no gap to the winner to split, so these totals are against the field’s typical pace each lap.'
    : 'There is no lap to compare with the winner’s, so these totals are against the field’s typical pace each lap.'
  const detail = `${why} Over ${plural(result.nLaps, 'counted lap')}. Every car pays fuel and tyre costs, so large figures there are normal.`
  const out = pickLeader(field, (b) => b.value, { better: 'higher', tieWithin: TIE_S })
  const thin = result.nClosedLaps === 0
  if (out.kind === 'tie' && (out.tied[0].value as number) > TIE_S) {
    return {
      headline: `${lead}${cap(joinNames(out.tied.map((b) => SUBJECT[b.key])))} cost ${name} about the same: about ${secs(out.tied[0].value as number)} each, in the model's split.`,
      detail, thin, view: 'field',
    }
  }
  const top = out.kind === 'clear' || out.kind === 'single' ? out.leader : out.kind === 'tie' ? out.tied[0] : null
  if (!top || (top.value as number) <= TIE_S) {
    return { headline: `${lead}The model's split finds no part that cost ${name} time against the field.`, detail, thin, view: 'field' }
  }
  return {
    headline: `${lead}${cap(SUBJECT[top.key])} ${top.key === 'tyres' ? 'were' : 'was'} ${name}'s biggest time cost: about ${secs(top.value as number)}, in the model's split.`,
    detail, thin, view: 'field',
  }
}

function gapTakeaway(name: string, winner: string, gap: WinnerGapRow, total: number, finish?: FinishRow): RaceLostTakeaway {
  const thin = isThinGap(gap)
  const laps = plural(gap.n_shared, 'lap')
  const place = finishText(finish)
  const placed = place ? `${name} ${place === 'not classified' ? 'was not classified' : `finished ${place}`}; ${winner} won.` : `${winner} won.`
  const scope = `Only the ${laps} with a full set of figures for both drivers are compared, so this is not the finishing gap.`

  if (total <= TIE_S) {
    const level = Math.abs(total) <= TIE_S
    return {
      headline: level
        ? `On the ${laps} compared, ${name} was level with ${winner}, so the model's split finds no time lost there.`
        : `On the ${laps} compared, ${name} was about ${secs(total)} faster than ${winner}, so the model's split finds no time lost there.`,
      detail: `${placed} ${scope} It cannot say how the race was lost on the other laps.`,
      thin, view: 'gap',
    }
  }

  const buckets = gapBuckets(gap)
  const back = buckets.filter((b) => isNum(b.value) && (b.value as number) < -TIE_S)
    .sort((a, b) => (a.value as number) - (b.value as number))
  const gave = back.length
    ? ` ${cap(joinNames(back.map((b) => `${SUBJECT[b.key]} (${secs(b.value as number)})`)))} went the other way.`
    : ''
  const detail = `${placed} On the ${laps} compared, ${name} was ${secs(total)} slower in total.${gave} ${scope}`
  const prefix = thin ? `Only a hint, from ${laps}: ` : ''
  // A sentence opens with a capital unless the "only a hint" prefix already opened it.
  const lower = (s: string) => (prefix ? s : cap(s))
  const out = pickLeader(buckets, (b) => b.value, { better: 'higher', tieWithin: TIE_S })
  const top = out.kind === 'clear' || out.kind === 'single' ? out.leader : out.kind === 'tie' ? out.tied[0] : null
  if (!top || (top.value as number) <= TIE_S) {
    return { headline: `${prefix}No single part of the model's split explains the time ${name} lost to ${winner}.`, detail, thin, view: 'gap' }
  }
  const v = top.value as number
  if (out.kind === 'tie') {
    return {
      headline: `${prefix}${lower(joinNames(out.tied.map((b) => SUBJECT[b.key])))} cost ${name} about equally against ${winner}: about ${secs(v)} each, in the model's split.`,
      detail, thin, view: 'gap',
    }
  }
  // "Most of" only when the part is at least half of the total and not bigger than it (other parts can offset).
  const isMost = v >= total / 2 && v <= total + TIE_S
  const sentence = isMost
    ? `${lower('most')} of the time ${name} lost to ${winner} came from ${SUBJECT[top.key]}: about ${secs(v)}, in the model's split.`
    : `${lower(SUBJECT[top.key])} cost ${name} the most against ${winner}: about ${secs(v)}, in the model's split.`
  return { headline: `${prefix}${sentence}`, detail, thin, view: 'gap' }
}
