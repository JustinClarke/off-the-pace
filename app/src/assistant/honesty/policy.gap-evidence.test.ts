// Gap-evidence rules (2026-11-28): GAP_EVIDENCE_CLOSE, GAP_EVIDENCE_UNCERTAIN, TRAFFIC_IMBALANCE_SENSITIVE,
// TRAFFIC_UNMEASURED, GAP_INTERVAL_APPROXIMATE. Each fails an answer that overclaims and passes one that says
// what the evidence allows, through the checker. Owner ruling 2026-11-28: the traffic flag is a qualitative
// sensitivity caveat (not evidence that traffic caused the gap); the range is nominal 95% with about 91%
// held-out coverage, never a plain 95% interval.
import { describe, it, expect } from 'vitest'
import { checkAnswer, checkRule, policy, type FactCard } from './checker'

const rule = (code: string) => policy.rules.find((r) => r.code === code)!
const CITE = '[card race.teammate_gap:2024_1:VER]'
const KEPT = 'Traffic laps were kept, so any time either driver lost in traffic is inside the gap.'
const card = (o: Record<string, unknown>): FactCard =>
  ({
    id: 'race.teammate_gap:2024_1:VER', kind: 'race.teammate_gap', metric: 'teammate_gap_s', label: 'computed', value: -0.08, unit: 's', n: 46, n_unit: 'laps',
    rating_trust_label: 'ok', skill_measure: 'teammate_paired_median', shared_input_group: 'race_rating', caveats: ['TRAFFIC_IN_GAP'],
    interval: { low: -0.15, high: 0.07, kind: 'ci_order_stat_median', level: 0.95 }, scope: { driver: 'VER', race: '2024_1' }, ...o,
  }) as FactCard
const say = (c: FactCard, answer: string) => ({ cards: [c], answer })
const close = card({ gap_evidence: 'close' })
const unc = card({ gap_evidence: 'uncertain' })
const gap = card({ gap_evidence: 'gap' })
const sensitive = card({ gap_evidence: 'gap', caveats: ['TRAFFIC_IN_GAP', 'TRAFFIC_IMBALANCE_SENSITIVE'] })
const unmeasured = card({ gap_evidence: 'gap', caveats: ['TRAFFIC_IN_GAP', 'TRAFFIC_UNMEASURED'] })
const MEASURE = 'the teammate-paired median gap'
const RANGE = 'nominal 95% range -0.43 to -0.13 s, which covered 91% of the time in testing'

describe('rules are active, placed after TRAFFIC_IN_GAP, scoped to the teammate gap', () => {
  const codes = ['GAP_EVIDENCE_CLOSE', 'GAP_EVIDENCE_UNCERTAIN', 'TRAFFIC_IMBALANCE_SENSITIVE', 'TRAFFIC_UNMEASURED', 'GAP_INTERVAL_APPROXIMATE']
  it('order and status', () => {
    const all = policy.rules.map((r) => r.code)
    const i = all.indexOf('TRAFFIC_IN_GAP')
    expect(all.slice(i + 1, i + 1 + codes.length)).toEqual(codes)
    for (const c of codes) {
      expect(rule(c).status).toBe('active')
      expect(rule(c).applies_to.pages).toEqual(['(no page) race.teammate_gap'])
    }
    expect(all).not.toContain('GAP_TRAFFIC_NOT_ROBUST')
    expect(all).not.toContain('GAP_TRAFFIC_UNMEASURED')
  })
  it('the traffic rules trigger on the caveat codes, never on a traffic field', () => {
    for (const c of ['TRAFFIC_IMBALANCE_SENSITIVE', 'TRAFFIC_UNMEASURED']) {
      expect(rule(c).triggers).toEqual([{ card: [{ field: 'caveats', op: 'has', value: c }] }])
    }
  })
})

describe('GAP_EVIDENCE_CLOSE', () => {
  const r = rule('GAP_EVIDENCE_CLOSE')
  it('fails "X beat Y"', () => {
    expect(checkRule(r, say(close, `Verstappen beat Perez by 0.08 s per lap ${CITE}. They were evenly matched.`)).verdict).toBe('fail')
  })
  it('fails naming a faster driver with no matched wording', () => {
    const v = checkRule(r, say(close, `Verstappen was faster than Perez, by 0.08 s per lap ${CITE}.`))
    expect(v.verdict).toBe('fail')
    expect(v.missing_wording.length).toBe(1)
    expect(v.forbidden_hits.length).toBeGreaterThan(0)
  })
  it('passes "evenly matched"', () => {
    const a = `Verstappen and Perez were evenly matched: ${MEASURE} was -0.08 s per lap (${RANGE}) ${CITE}. ${KEPT}`
    expect(checkRule(r, say(close, a)).verdict).toBe('pass')
    expect(checkAnswer(say(close, a)).ok).toBe(true)
  })
  it('does not fire on a gap card', () => {
    expect(checkRule(r, say(gap, `Verstappen's median lap was 0.08 s quicker ${CITE}.`)).verdict).toBe('not_fired')
  })
})

describe('GAP_EVIDENCE_UNCERTAIN', () => {
  const r = rule('GAP_EVIDENCE_UNCERTAIN')
  it('fails naming a winner with "clearly"', () => {
    expect(checkRule(r, say(unc, `Verstappen was clearly faster than Perez ${CITE}. The data cannot say who was faster.`)).verdict).toBe('fail')
  })
  it('fails when it does not say the data cannot tell', () => {
    expect(checkRule(r, say(unc, `Verstappen's median lap was 0.08 s quicker ${CITE}.`)).verdict).toBe('fail')
  })
  it('passes "cannot say who was faster"', () => {
    const a = `The data cannot say who was faster: ${MEASURE} was -0.12 s per lap but the ${RANGE}, includes zero ${CITE}. ${KEPT}`
    expect(checkRule(r, say(unc, a)).verdict).toBe('pass')
    expect(checkAnswer(say(unc, a)).ok).toBe(true)
  })
})

describe('TRAFFIC_IMBALANCE_SENSITIVE', () => {
  const r = rule('TRAFFIC_IMBALANCE_SENSITIVE')
  const base = `${MEASURE} was -0.271 s per lap ${CITE}. ${KEPT}`
  it('fails "traffic explains the gap"', () => {
    expect(checkRule(r, say(sensitive, `${base} Traffic explains the gap.`)).verdict).toBe('fail')
    expect(checkRule(r, say(sensitive, `${base} Traffic could explain this gap, so it is sensitive to measured traffic imbalance.`)).verdict).toBe('fail')
  })
  it('fails "because of traffic" and "due to traffic"', () => {
    expect(checkRule(r, say(sensitive, `${base} The comparison is sensitive to measured traffic imbalance, but he was slower because of traffic.`)).verdict).toBe('fail')
    expect(checkRule(r, say(sensitive, `${base} Sensitive to traffic imbalance; the loss was due to traffic.`)).verdict).toBe('fail')
  })
  it('fails a certain gap, and an answer that says nothing about sensitivity', () => {
    expect(checkRule(r, say(sensitive, `${base} Verstappen was definitely quicker.`)).verdict).toBe('fail')
    expect(checkRule(r, say(sensitive, base)).verdict).toBe('fail')
  })
  it('passes "sensitive to measured traffic imbalance"', () => {
    const a = `${base} The comparison is sensitive to measured traffic imbalance; that is a sensitivity check, not evidence of what caused the gap.`
    expect(checkRule(r, say(sensitive, a)).verdict).toBe('pass')
    expect(checkAnswer(say(sensitive, a)).ok).toBe(true)
  })
  it('does not fire without the caveat', () => {
    expect(checkRule(r, say(gap, `${MEASURE} was -0.271 s per lap ${CITE}.`)).verdict).toBe('not_fired')
  })
})

describe('TRAFFIC_UNMEASURED', () => {
  const r = rule('TRAFFIC_UNMEASURED')
  it('fails with no mention that traffic was not measured', () => {
    expect(checkRule(r, say(unmeasured, `${MEASURE} was -0.271 s per lap ${CITE}. ${KEPT}`)).verdict).toBe('fail')
  })
  it('fails a causal claim or a clean-air claim', () => {
    const ok = 'Traffic proximity could not be measured on most of these laps.'
    expect(checkRule(r, say(unmeasured, `${MEASURE} was -0.271 s per lap, due to traffic ${CITE}. ${ok}`)).verdict).toBe('fail')
    expect(checkRule(r, say(unmeasured, `${MEASURE} was -0.271 s per lap, run in clean air ${CITE}. ${ok}`)).verdict).toBe('fail')
  })
  it('passes "traffic could not be measured"', () => {
    const a = `${MEASURE} was -0.271 s per lap ${CITE}. ${KEPT} Traffic proximity could not be measured on most of these laps.`
    expect(checkRule(r, say(unmeasured, a)).verdict).toBe('pass')
    expect(checkAnswer(say(unmeasured, a)).ok).toBe(true)
  })
})

describe('GAP_INTERVAL_APPROXIMATE', () => {
  const r = rule('GAP_INTERVAL_APPROXIMATE')
  it('has no required wording (forbidden-only rule)', () => {
    expect(r.required_wording.all_of).toEqual([])
  })
  it('fails "95% certain it lies between" and "guaranteed to be between"', () => {
    expect(checkRule(r, say(gap, `${MEASURE} was -0.271 s per lap, and we are 95% certain it lies in -0.43 to -0.13 s ${CITE}. ${KEPT}`)).verdict).toBe('fail')
    expect(checkRule(r, say(gap, `The gap is guaranteed to be between -0.43 and -0.13 s ${CITE}. ${KEPT}`)).verdict).toBe('fail')
  })
  it('fails an unqualified "95% CI" or "95% range"', () => {
    expect(checkRule(r, say(gap, `${MEASURE} was -0.271 s per lap, 95% CI -0.43 to -0.13 ${CITE}. ${KEPT}`)).verdict).toBe('fail')
    expect(checkRule(r, say(gap, `${MEASURE} was -0.271 s per lap, with a 95% range of -0.43 to -0.13 s ${CITE}. ${KEPT}`)).verdict).toBe('fail')
    expect(checkRule(r, say(gap, `${MEASURE} was -0.271 s per lap, approximate 95% range -0.43 to -0.13 s ${CITE}. ${KEPT}`)).verdict).toBe('fail')
  })
  it('fails "nominal 95%" with no observed coverage', () => {
    expect(checkRule(r, say(gap, `${MEASURE} was -0.271 s per lap, nominal 95% range -0.43 to -0.13 s ${CITE}. ${KEPT}`)).verdict).toBe('fail')
  })
  it('passes nominal 95% with the tested coverage (91%, 90.7% or "about 91%")', () => {
    for (const cov of ['which covered about 91% of the time in testing', 'which covered 91% of the time in testing', 'observed coverage 90.7% in held-out testing']) {
      expect(checkRule(r, say(gap, `${MEASURE} was -0.271 s per lap (nominal 95% range -0.43 to -0.13 s, ${cov}) ${CITE}. ${KEPT}`)).verdict, cov).toBe('pass')
    }
  })
  it('passes an answer that quotes no range', () => {
    expect(checkRule(r, say(gap, `${MEASURE} was -0.271 s per lap ${CITE}. ${KEPT}`)).verdict).toBe('pass')
  })
  it('does not fire on a card with no interval', () => {
    expect(checkRule(r, say(card({ interval: null }), `${MEASURE} ${CITE}.`)).verdict).toBe('not_fired')
  })
})

describe('GAP_INTERVAL_APPROXIMATE is scoped to sentences citing the race-gap card', () => {
  const season: FactCard = {
    id: 'season.teammate_gap:2024:VER', metric: 'teammate_gap_s', value: -0.3, unit: 's', n: 22, n_unit: 'races',
    interval: { low: -0.5, high: -0.1, kind: 'ci_normal_95', level: 0.95 }, caveats: [],
  }
  const r = rule('GAP_INTERVAL_APPROXIMATE')
  it('a season card\'s "95% CI" in another sentence does not trip it', () => {
    const answer = `Over 2024 the gap was -0.3 s (95% CI -0.5 to -0.1) [card ${season.id}]. In Bahrain ${MEASURE} was -0.08 s (${RANGE}) ${CITE}.`
    expect(checkRule(r, { cards: [gap, season], answer }).verdict).toBe('pass')
  })
  it('an unqualified "95% CI" in the race-gap sentence still fails', () => {
    const answer = `Over 2024 the gap was -0.3 s [card ${season.id}]. In Bahrain ${MEASURE} was -0.08 s (95% CI -0.43 to -0.13) ${CITE}.`
    expect(checkRule(r, { cards: [gap, season], answer }).verdict).toBe('fail')
  })
  it('"nominal 95%" with no coverage in the race-gap sentence fails', () => {
    const answer = `In Bahrain ${MEASURE} was -0.08 s (nominal 95% range -0.43 to -0.13) ${CITE}.`
    expect(checkRule(r, say(gap, answer)).verdict).toBe('fail')
  })
  it('the card note wording, copied into an answer next to a held card, passes the whole policy on interval wording', () => {
    const answer = `In Bahrain ${MEASURE} was -0.08 s (range: nominal 95%, 91% coverage in held-out testing) ${CITE}.`
    expect(checkRule(r, say(gap, answer)).verdict).toBe('pass')
    const held = checkRule(rule('HELD_CARD_WORDING'), { cards: [gap, { id: 'held.x', metric: 'x', value: null, label: 'held', status: 'held' } as FactCard], answer })
    expect(held.fired_by.length).toBeGreaterThan(0)
    expect(held.forbidden_hits).toEqual([])
  })
})
