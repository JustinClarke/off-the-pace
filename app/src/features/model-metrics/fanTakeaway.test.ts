import { describe, it, expect } from 'vitest'
import { metricsCaveats, metricsTakeaway, modelCopy, qualityOf, rangeVerdict, verdictOf, weakGroups } from './fanTakeaway'
import type { ModelMetricsResult, ModelSummaryRow } from './transform'

const model = (name: string, extra: Partial<ModelSummaryRow> = {}): ModelSummaryRow => ({
  name, family: name, kind: 'quantile', headline_metric: 'pinball', cv_headline: 1, eval_headline: 0.8, baseline_headline: 1,
  beats_baseline: true, n_train_rows: 100, quantile_alpha: null, attainable: null, interval: null,
  beats_baseline_significant: true, ...extra,
})
const input = (models: ModelSummaryRow[], holdout_note = '') => ({ models, evaluation_season: 2025, holdout_note })
const A = 'cliff_classifier'
const B = 'stint_life_regressor'

describe('verdictOf', () => {
  it('covers every outcome', () => {
    expect(verdictOf(model(A))).toBe('better')
    expect(verdictOf(model(A, { beats_baseline_significant: false }))).toBe('unsure')
    expect(verdictOf(model(A, { beats_baseline_significant: null }))).toBe('unchecked')
    expect(verdictOf(model(A, { beats_baseline: false }))).toBe('not')
  })
})

describe('metricsTakeaway', () => {
  it('empty', () => {
    expect(metricsTakeaway(input([])).headline).toMatch(/no model scores/)
  })
  it('single', () => {
    expect(metricsTakeaway(input([model(A)])).headline).toBe('The one prediction model beats a simple guess.')
    expect(metricsTakeaway(input([model(A, { beats_baseline: false })])).headline).toBe('The one prediction model does not beat a simple guess.')
  })
  it('all beat it, with the reused-season caveat', () => {
    const t = metricsTakeaway(input([model(A), model(B)], 'consumed as a selection fold'))
    expect(t.headline).toBe('All 2 prediction models beat a simple guess.')
    expect(t.detail).toContain('2025 season')
    expect(t.detail).toContain('not an untouched test')
  })
  it('some beat it, naming the rest', () => {
    const t = metricsTakeaway(input([model(A), model(B, { beats_baseline_significant: false }), model('degradation_regressor_p50', { beats_baseline: false })]))
    expect(t.headline).toBe('1 of 3 prediction models clearly beats a simple guess.')
    expect(t.detail).toContain('Too close or not checked: Laps left in the stint.')
    expect(t.detail).toContain('Behind the simple guess: Tyre time loss: middle guess.')
    expect(t.detail).not.toContain('untouched')
  })
  it('only close calls', () => {
    expect(metricsTakeaway(input([model(A, { beats_baseline_significant: false }), model(B, { beats_baseline: false })])).headline)
      .toBe('No prediction model clearly beats a simple guess yet.')
  })
  it('none', () => {
    const none = [model(A, { beats_baseline: false }), model(B, { beats_baseline: false })]
    expect(metricsTakeaway(input(none)).headline).toBe('None of the 2 prediction models beats a simple guess.')
  })
})

describe('qualityOf', () => {
  it('lower is better', () => {
    expect(qualityOf(model(A))).toMatchObject({ value: '20%', meaning: 'less error than the simple guess.' })
    expect(qualityOf(model(A, { eval_headline: 1.1 })).meaning).toBe('more error than the simple guess.')
    expect(qualityOf(model(A, { eval_headline: 1 })).value).toBe('0%')
    expect(qualityOf(model(A, { baseline_headline: 0 })).meaning).toBe('error score.')
  })
  it('higher is better shows the score out of 1', () => {
    const q = qualityOf(model(A, { headline_metric: 'macro_f1', eval_headline: 0.388, baseline_headline: 0.196 }))
    expect(q.value).toBe('0.39')
    expect(q.meaning).toContain('scores 0.20')
  })
})

describe('modelCopy', () => {
  it('names known models and title-cases unknown ones', () => {
    expect(modelCopy(A).name).toBe('Tyre cliff timing')
    expect(modelCopy('pit_window_model').name).toBe('Pit window model')
  })
})

describe('rangeVerdict', () => {
  const cal = (c: number) => ({ nominal: 0.8, raw_empirical_coverage: c, conformal_empirical_coverage: c, mean_interval_width: 5, n: 10 })
  it('on target, wide, narrow', () => {
    expect(rangeVerdict(cal(0.815))).toContain('close to the 80%')
    expect(rangeVerdict(cal(0.9))).toContain('wide side')
    expect(rangeVerdict(cal(0.6))).toContain('too narrow')
  })
})

describe('weakGroups', () => {
  const c = (dimension: string, cohort: string, n: number, beats = false) => ({ dimension, cohort, n, model: 1, baseline: 0.5, beats_baseline: beats })
  it('merges repeats and drops winners', () => {
    expect(weakGroups([c('circuit_key', 'british_grand_prix', 144), c('circuit_key', 'british_grand_prix', 89), c('compound', 'INTERMEDIATE', 94), c('compound', 'SOFT', 5, true)])).toEqual([
      { id: 'circuit_key:british_grand_prix', label: 'British Grand Prix', laps: '89 to 144 laps' },
      { id: 'compound:INTERMEDIATE', label: 'Intermediate tyres', laps: '94 laps' },
    ])
  })
  it('empty', () => expect(weakGroups([])).toEqual([]))
})

describe('metricsCaveats', () => {
  const base = {
    models: [model(A, { attainable: { fraction: 0.61, scope: 'stint_level', isBinding: true, verdict: null, betweenStintShare: null } }),
      model(B, { attainable: { fraction: 1.1, scope: 'stint_level', isBinding: false, verdict: null, betweenStintShare: null } })],
    evaluation_season: 2025, holdout_note: '', training_seasons: [2018, 2025], n_training_rows: 1000,
    claimsInsideNoise: [] as string[], limitations: [] as string[],
  } as unknown as ModelMetricsResult
  it('only states what the card states', () => {
    const text = metricsCaveats(base).join(' ')
    expect(text).not.toContain('has changed since')
    expect(text).not.toContain('untouched')
    expect(text).toContain('Tyre cliff timing about 61%')
    expect(text).toContain('For Laps left in the stint, no ceiling')
  })
  it('translates stated limitations', () => {
    const text = metricsCaveats({ ...base, claimsInsideNoise: [A], limitations: ['LABEL SPINE: NOT COMPARABLE AT FIXED TARGET', 'THE CALIBRATION DEFECT IS NOT FIXED.'] }).join(' ')
    expect(text).toContain('has changed since')
    expect(text).toContain('do not reliably match')
    expect(text).toContain('For Tyre cliff timing, the lead')
  })
})
