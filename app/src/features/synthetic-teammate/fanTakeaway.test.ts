import { describe, it, expect } from 'vitest'
import { syntheticTakeaway, teammateNames } from './fanTakeaway'
import type { SyntheticTmPoint } from './transform'

const row = (driver_id: string, gap: number, n_races = 20, teammate_driver_id = 'ZZZ'): SyntheticTmPoint => ({
  driver_id, teammate_driver_id, constructor_id: 'team', n_races, avg_skill_proxy_s: gap, avg_quality_weight: 0.7, verdict: 'even',
})
const name = (c: string) => `Name ${c}`

describe('syntheticTakeaway', () => {
  it('empty', () => {
    expect(syntheticTakeaway([], 2025, name).headline).toBe('There are no teammate comparisons for 2025 yet.')
  })
  it('thin: nobody has enough races', () => {
    const t = syntheticTakeaway([row('AAA', 0.5, 2)], 2025, name)
    expect(t.thin).toBe(true)
    expect(t.headline).toContain('Name AAA compares best so far')
  })
  it('tie', () => {
    const t = syntheticTakeaway([row('AAA', 0.4), row('BBB', 0.398), row('CCC', -0.4)], 2025, name)
    expect(t.headline).toBe('Name AAA and Name BBB are level for the biggest edge over a model teammate in 2025: about 0.40s a lap.')
  })
  it('clear leader, skipping a driver with too few races', () => {
    const t = syntheticTakeaway([row('THN', 2, 2), row('AAA', 1.188, 22, 'BBB, CCC'), row('DDD', 0.41)], 2025, name)
    expect(t.headline).toBe('Name AAA beat the model teammate by the most in 2025: about 1.19s a lap.')
    expect(t.detail).toContain('Compared with Name BBB and Name CCC over 22 races.')
    expect(t.detail).toContain('Next best: Name DDD, about 0.41s a lap faster.')
    expect(t.detail).toContain('not a real driver')
  })
  it('single', () => {
    const t = syntheticTakeaway([row('AAA', 0.3)], 2025, name)
    expect(t.headline).toContain('Name AAA beat the model teammate by the most')
    expect(t.detail).not.toContain('Next best')
  })
  it('a leader inside the even band is too close to call', () => {
    expect(syntheticTakeaway([row('AAA', 0.08), row('BBB', -0.08)], 2025, name).headline).toMatch(/^Too close to call/)
    expect(syntheticTakeaway([row('AAA', 0.05), row('BBB', 0.05)], 2025, name).headline).toMatch(/^Too close to call/)
  })
  it('all values negative', () => {
    expect(syntheticTakeaway([row('AAA', -0.2), row('BBB', -0.5)], 2025, name).headline).toMatch(/no driver was clearly faster/)
  })
})

describe('teammateNames', () => {
  it('joins an aggregated list', () => {
    expect(teammateNames('AAA, BBB', name)).toBe('Name AAA and Name BBB')
  })
})
