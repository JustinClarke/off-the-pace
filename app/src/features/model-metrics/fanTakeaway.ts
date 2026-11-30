// Plain-English reading of the model card for Fan view: names, verdicts, the headline and the caveats.
// Everything is derived from the transform result. Pure; see fanTakeaway.test.ts.
import { fmtPct, joinNames, plural } from '../../ui/fan'
import { metricDirectionLabel } from './transform'
import type { CalibrationSummary, CohortRow, ModelMetricsResult, ModelSummaryRow } from './transform'

/** The tolerance the Engineer calibration chart already uses to colour the range as on target. */
export const RANGE_TOLERANCE = 0.02

interface ModelCopy {
  name: string
  predicts: string
  guess: string
}

const COPY: Record<string, ModelCopy> = {
  degradation_regressor_p10: {
    name: 'Tyre time loss: low end',
    predicts: 'The low end of the extra time a tyre will cost over the next five laps.',
    guess: 'the low end seen before for the same tyre, track and tyre age',
  },
  degradation_regressor_p50: {
    name: 'Tyre time loss: middle guess',
    predicts: 'The central guess for the extra time a tyre will cost over the next five laps.',
    guess: 'the typical figure for the same tyre, track and tyre age',
  },
  degradation_regressor_p90: {
    name: 'Tyre time loss: high end',
    predicts: 'The high end of the extra time a tyre will cost over the next five laps.',
    guess: 'the high end seen before for the same tyre, track and tyre age',
  },
  cliff_classifier: {
    name: 'Tyre cliff timing',
    predicts: 'When the tyre will suddenly lose pace: within 2 laps, 3 to 5, 6 or more, or not this stint.',
    guess: 'always giving the most common answer',
  },
  stint_life_regressor: {
    name: 'Laps left in the stint',
    predicts: 'How many more laps the car will run on this set of tyres.',
    guess: 'the average laps left for the same tyre, track and tyre age',
  },
}

export function modelCopy(name: string): ModelCopy {
  return COPY[name] ?? {
    name: name.split('_').filter(Boolean).map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w)).join(' '),
    predicts: 'A model with no plain description yet.',
    guess: 'a simple comparison',
  }
}

export type Verdict = 'better' | 'unsure' | 'unchecked' | 'not'

/** "Beats the simple guess" is only claimed when the margin held up across the test rounds. */
export function verdictOf(m: ModelSummaryRow): Verdict {
  if (!m.beats_baseline) return 'not'
  if (m.beats_baseline_significant === true) return 'better'
  return m.beats_baseline_significant === false ? 'unsure' : 'unchecked'
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  better: 'Beats the simple guess',
  unsure: 'Too close to call',
  unchecked: 'Ahead, margin not checked',
  not: 'Does not beat the simple guess',
}

export interface Quality {
  /** The big figure. */
  value: string
  /** What the figure means, in the same breath. */
  meaning: string
  /** The raw scores, with the good direction. */
  scores: string
}

export function qualityOf(m: ModelSummaryRow): Quality {
  const mine = m.eval_headline.toFixed(2)
  const theirs = m.baseline_headline.toFixed(2)
  if (metricDirectionLabel(m.headline_metric) === 'higher') {
    return {
      value: mine,
      meaning: `out of 1 for getting the answers right, each kind counted equally. The simple guess scores ${theirs}.`,
      scores: 'Higher is better.',
    }
  }
  const scores = `Error score ${mine} against ${theirs} for the simple guess. Lower is better.`
  if (!m.baseline_headline) return { value: mine, meaning: 'error score.', scores }
  const gain = Math.round(((m.baseline_headline - m.eval_headline) / Math.abs(m.baseline_headline)) * 100)
  if (gain === 0) return { value: '0%', meaning: 'difference in error from the simple guess.', scores }
  return { value: `${Math.abs(gain)}%`, meaning: `${gain > 0 ? 'less' : 'more'} error than the simple guess.`, scores }
}

export interface MetricsTakeaway {
  headline: string
  detail: string
}

/** True when the card says the test season was also used to choose the model's inputs. */
export function testSeasonReused(holdoutNote: string | undefined): boolean {
  return /selection fold/i.test(holdoutNote ?? '')
}

export function metricsTakeaway(
  result: Pick<ModelMetricsResult, 'models' | 'evaluation_season' | 'holdout_note'>,
): MetricsTakeaway {
  const { models } = result
  const n = models.length
  if (n === 0) return { headline: 'There are no model scores to show yet.', detail: 'The model file lists no models.' }

  const named = (v: Verdict) => models.filter((m) => verdictOf(m) === v).map((m) => modelCopy(m.name).name)
  const better = named('better').length
  const unsure = [...named('unsure'), ...named('unchecked')]
  const not = named('not')

  let headline: string
  if (better === n) headline = n === 1 ? 'The one prediction model beats a simple guess.' : `All ${n} prediction models beat a simple guess.`
  else if (better > 0) headline = `${better} of ${n} prediction models clearly ${better === 1 ? 'beats' : 'beat'} a simple guess.`
  else if (unsure.length > 0) headline = 'No prediction model clearly beats a simple guess yet.'
  else headline = n === 1 ? 'The one prediction model does not beat a simple guess.' : `None of the ${n} prediction models beats a simple guess.`

  const parts: string[] = []
  if (unsure.length) parts.push(`Too close or not checked: ${joinNames(unsure)}.`)
  if (not.length && better + unsure.length > 0) parts.push(`Behind the simple guess: ${joinNames(not)}.`)
  parts.push(`Scored on the ${result.evaluation_season} season. Beating a simple guess does not make a prediction precise.`)
  if (testSeasonReused(result.holdout_note)) parts.push('That season also helped design the models, so it is not an untouched test.')
  return { headline, detail: parts.join(' ') }
}

export function rangeVerdict(cal: CalibrationSummary): string {
  const got = fmtPct(cal.conformal_empirical_coverage)
  const aim = fmtPct(cal.nominal)
  if (Math.abs(cal.conformal_empirical_coverage - cal.nominal) < RANGE_TOLERANCE) {
    return `The real figure landed inside the likely range ${got} of the time, close to the ${aim} it aims for.`
  }
  return cal.conformal_empirical_coverage > cal.nominal
    ? `The real figure landed inside the likely range ${got} of the time, above the ${aim} it aims for: the range is on the wide side.`
    : `The real figure landed inside the likely range ${got} of the time, short of the ${aim} it aims for: the range is too narrow.`
}

export interface WeakGroup {
  id: string
  label: string
  laps: string
}

function groupLabel(c: CohortRow): string {
  const words = c.cohort.toLowerCase().split('_').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
  return c.dimension === 'compound' ? `${words} tyres` : words
}

/** Groups of laps where a model did no better than the simple guess, one entry per group (same rows Engineer lists). */
export function weakGroups(cohorts: readonly CohortRow[]): WeakGroup[] {
  const byId = new Map<string, { label: string; ns: number[] }>()
  for (const c of cohorts) {
    if (c.beats_baseline) continue
    const id = `${c.dimension}:${c.cohort}`
    const entry = byId.get(id) ?? { label: groupLabel(c), ns: [] }
    entry.ns.push(c.n)
    byId.set(id, entry)
  }
  return [...byId.entries()].map(([id, { label, ns }]) => {
    const lo = Math.min(...ns)
    const hi = Math.max(...ns)
    return { id, label, laps: lo === hi ? plural(lo, 'lap') : `${lo.toLocaleString()} to ${plural(hi, 'lap')}` }
  })
}

/** The model card's caveats in plain words. Sentences about a specific limitation appear only if the card states it. */
export function metricsCaveats(result: ModelMetricsResult): string[] {
  const seasons = result.training_seasons
  const span = seasons.length ? `${Math.min(...seasons)} to ${Math.max(...seasons)}` : 'past seasons'
  const out: string[] = [
    `The scores come from the ${result.evaluation_season} season, predicted by a version of each model that learned only from earlier seasons. The models you use now learned from ${span} (${plural(result.n_training_rows, 'lap')}).`,
    'Each model is compared with a simple guess, and the margin is checked across five test rounds. Laps in the same stint rise and fall together, so a single score on its own would sound more certain than it is.',
  ]
  if (testSeasonReused(result.holdout_note)) {
    out.push(`${result.evaluation_season} also helped decide what the models look at, so it is not an untouched test. No 2026 races are scored here.`)
  }
  if (result.claimsInsideNoise.length) {
    out.push(`For ${joinNames(result.claimsInsideNoise.map((c) => modelCopy(c).name))}, the lead over the simple guess is too small to separate from luck.`)
  }

  const has = (re: RegExp) => result.limitations.some((l) => re.test(l))
  if (has(/NOT COMPARABLE AT FIXED TARGET/i)) {
    out.push('How the thing being predicted is measured has changed since these models were trained, so these scores cannot be compared with scores measured the new way.')
  }
  if (has(/NOT COMPARABLE TO v\d/i)) {
    out.push('Do not compare these scores with older model versions: some of them predicted a differently measured quantity.')
  }
  if (has(/CALIBRATION DEFECT IS NOT FIXED/i)) {
    out.push('The laps-left model has a known weakness: its odds do not reliably match what really happens.')
  }
  if (has(/priors? are NULL/i)) {
    out.push('For many laps (older tyre types and some tracks) the models have no earlier estimate of when the cliff comes.')
  }

  const capped = result.models.filter((m) => m.attainable?.fraction != null && m.attainable.fraction <= 1)
  if (capped.length) {
    const list = capped.map((m) => `${modelCopy(m.name).name} about ${fmtPct(m.attainable!.fraction!)}`)
    out.push(`A perfect score is not possible here. Measured against the model file's estimate of the best that could be reached: ${joinNames(list)}.`)
  }
  const open = result.models.filter((m) => (m.attainable?.fraction ?? 0) > 1)
  if (open.length) {
    out.push(`For ${joinNames(open.map((m) => modelCopy(m.name).name))}, no ceiling has been worked out. That does not mean the model is close to perfect.`)
  }
  return out
}
