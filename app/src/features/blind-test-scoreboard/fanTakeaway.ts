// Fan sentences for "Did the model call it?", built only from the transform result. Pure; see fanTakeaway.test.ts.
// A "cliff window" is the classifier's four-way answer, scored lap by lap (the data has no per-stint score).
import { fmtCount, fmtPct, plural } from '../../ui/fan'
import { CLIFF_CLASSES } from './transform'
import type { CliffClass, ConfusionCell, ScoreboardResult } from './transform'

/** Display rule only: with fewer scored laps than this the headline does not judge the model. */
export const MIN_LAPS = 100
/** The tolerance the Engineer coverage badge already uses to call the likely range on target. */
export const RANGE_TOLERANCE = 0.05

export const WINDOW_LABELS: Record<CliffClass, string> = {
  '0_to_2': 'Cliff within 2 laps',
  '3_to_5': 'Cliff 3 to 5 laps away',
  '6_plus': 'Cliff 6+ laps away',
  none_in_stint: 'No cliff this stint',
}

const ALWAYS: Record<CliffClass, string> = {
  '0_to_2': 'a cliff within 2 laps',
  '3_to_5': 'a cliff 3 to 5 laps away',
  '6_plus': 'a cliff 6 or more laps away',
  none_in_stint: 'no cliff',
}

export interface CliffWindow {
  cls: CliffClass
  /** Laps where this is what really happened. */
  total: number
  right: number
  share: number | null
}

export interface CliffCalls {
  total: number
  right: number
  share: number | null
  /** The score for giving the most common real answer on every lap. */
  guess: { cls: CliffClass; share: number } | null
  windows: CliffWindow[]
}

export function cliffCalls(cells: readonly ConfusionCell[]): CliffCalls {
  const windows: CliffWindow[] = CLIFF_CLASSES.map((cls) => {
    const column = cells.filter((c) => c.actual === cls)
    const total = column.reduce((s, c) => s + c.count, 0)
    const right = column.find((c) => c.predicted === cls)?.count ?? 0
    return { cls, total, right, share: total > 0 ? right / total : null }
  })
  const total = windows.reduce((s, w) => s + w.total, 0)
  const right = windows.reduce((s, w) => s + w.right, 0)
  if (total === 0) return { total, right, share: null, guess: null, windows }
  const common = windows.reduce((a, b) => (b.total > a.total ? b : a))
  return { total, right, share: right / total, guess: { cls: common.cls, share: common.total / total }, windows }
}

export interface BlindTakeaway {
  headline: string
  detail: string
  thin: boolean
}

export interface BlindContext {
  season: number
  /** True when the shipped models learned from this season, so it is not a blind test. */
  inSample: boolean
  /** Plain words for the active filters ("Soft tyres"), or null for the whole season. */
  scope?: string | null
}

export function blindTakeaway(calls: CliffCalls, { season, inSample, scope }: BlindContext): BlindTakeaway {
  const only = scope ? `${scope} only. ` : ''
  const sample = inSample
    ? `The model learned from ${season}, so this flatters it: it is not a blind test.`
    : `The model never saw ${season} while it was learning.`
  if (calls.total === 0 || calls.share === null || !calls.guess) {
    return { headline: 'There are no laps to score for this choice.', detail: `${only}Try all tyres and all circuits.`, thin: false }
  }
  if (calls.total < MIN_LAPS) {
    return {
      headline: `Only ${plural(calls.total, 'lap')} here: too few to judge the model.`,
      detail: `${only}It picked the right cliff window on ${fmtCount(calls.right)} of them. ${sample}`,
      thin: true,
    }
  }
  const pct = fmtPct(calls.share)
  const headline = inSample
    ? `On ${season} laps it had already learned from, the model picked the right cliff window ${pct} of the time.`
    : `On races it never saw, the model picked the right cliff window on ${pct} of laps.`
  const mine = Math.round(calls.share * 100)
  const theirs = Math.round(calls.guess.share * 100)
  const answer = ALWAYS[calls.guess.cls]
  const versus =
    mine > theirs
      ? `Answering “${answer}” every time would score ${theirs}%, so the model is ${plural(mine - theirs, 'point')} better.`
      : mine === theirs
        ? `Answering “${answer}” every time would also score ${theirs}%: too close to call.`
        : `Answering “${answer}” every time would score ${theirs}%, which beats the model here.`
  return { headline, detail: `${only}${versus} ${sample}`, thin: false }
}

/** How often the real figure fell inside the model's likely range, in words. null when nothing was measured. */
export function rangeSentence(stat: ScoreboardResult['coverageStat']): string | null {
  if (stat.n === 0) return null
  const got = fmtPct(stat.empirical)
  const aim = fmtPct(stat.nominal)
  const lead = `The real figure landed inside the model's likely range on ${got} of ${plural(stat.n, 'lap')}`
  if (Math.abs(stat.empirical - stat.nominal) <= RANGE_TOLERANCE) return `${lead}, close to the ${aim} it aims for.`
  return stat.empirical > stat.nominal
    ? `${lead}, more than the ${aim} it aims for, so the range is on the wide side here.`
    : `${lead}, short of the ${aim} it aims for, so the range is too narrow here.`
}

/** "italian_grand_prix" -> "Italian Grand Prix". */
export function circuitLabel(key: string): string {
  return key.split('_').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
}

/** "INTERMEDIATE" -> "Intermediate". */
export function compoundLabel(compound: string): string {
  return compound ? compound[0].toUpperCase() + compound.slice(1).toLowerCase() : compound
}
