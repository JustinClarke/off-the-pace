// TRAFFIC_IN_GAP: the race teammate gap keeps traffic laps (re-audit 2026-11-28), so wording that says
// they were left out, calls the gap pure skill or says it is corrected for traffic must fail, and the
// era-rating rule AIR_STATE_FILTER must no longer endorse "traffic laps were left out".
import { describe, it, expect } from 'vitest'
import { checkAnswer, checkRule, policy, type FactCard } from './checker'

const rule = (code: string) => policy.rules.find((r) => r.code === code)!
const card: FactCard = {
  id: 'race.teammate_gap:2024_1:VER', metric: 'teammate_gap_s', label: 'computed', value: -0.622, unit: 's', n: 46, n_unit: 'laps',
  caveats: ['TRAFFIC_IN_GAP'], scope: { driver: 'VER', race: '2024_1' },
} as FactCard
const say = (answer: string) => ({ cards: [card], answer })
const CITE = '[card race.teammate_gap:2024_1:VER]'
const KEPT = 'Traffic laps were kept, so any time either driver lost in traffic is inside that gap.'

describe('TRAFFIC_IN_GAP', () => {
  const r = rule('TRAFFIC_IN_GAP')
  it('is active and follows AIR_STATE_FILTER', () => {
    expect(r.status).toBe('active')
    const codes = policy.rules.map((x) => x.code)
    expect(codes.indexOf('TRAFFIC_IN_GAP')).toBe(codes.indexOf('AIR_STATE_FILTER') + 1)
  })
  it('fails "traffic laps were left out"', () => {
    expect(checkRule(r, say(`Verstappen was 0.622 s quicker than Perez; traffic laps were left out ${CITE}. ${KEPT}`)).verdict).toBe('fail')
  })
  it('fails "pure driver skill"', () => {
    expect(checkRule(r, say(`That 0.622 s gap is pure driver skill ${CITE}. ${KEPT}`)).verdict).toBe('fail')
  })
  it('fails "corrected for traffic"', () => {
    expect(checkRule(r, say(`Verstappen was 0.622 s quicker, corrected for traffic ${CITE}. ${KEPT}`)).verdict).toBe('fail')
  })
  it('passes wording that says traffic laps were kept', () => {
    const a = `On the 46 laps both drivers ran clean, Verstappen's median lap was 0.622 s quicker than Perez's in Bahrain 2024 ${CITE}. ${KEPT}`
    expect(checkRule(r, say(a)).verdict).toBe('pass')
    expect(checkAnswer(say(a)).ok).toBe(true)
  })
  it('fails an answer with no traffic wording at all', () => {
    expect(checkRule(r, say(`Verstappen was 0.622 s quicker than Perez ${CITE}.`)).verdict).toBe('fail')
  })
  it('AIR_STATE_FILTER now fails an answer saying "traffic laps were left out"', () => {
    const era = {
      id: 'era_rating.season:2024:LEC', metric: 'era_adjusted_rating', label: 'modelled', value: 0.31, unit: 's', n: 24, n_unit: 'races',
      caveats: ['AIR_STATE_FILTER'], skill_measure: 'era_rating', scope: { driver: 'LEC', season: '2024' },
    } as FactCard
    const a = 'Leclerc\'s 2024 era rating was 0.31 s; traffic laps were left out [card era_rating.season:2024:LEC]. It is not a dirty-air estimate.'
    expect(checkRule(rule('AIR_STATE_FILTER'), { cards: [era], answer: a }).verdict).toBe('fail')
  })
})
