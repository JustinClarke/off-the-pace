import { describe, it, expect } from 'vitest'
import { wetTakeaway } from './fanTakeaway'
import type { WetSpecialistRow } from './transform'

const row = (driver_id: string, adv: number, weight = 0.6, wet = 9): WetSpecialistRow => ({
  driver_id, wet_races: wet, dry_races: 40, wet_skill_s: 0, dry_skill_s: 0, wet_advantage_s: adv, sample_weight: weight, tier: 'slight-edge',
})
const name = (c: string) => `Name ${c}`

describe('wetTakeaway', () => {
  it('empty', () => {
    expect(wetTakeaway([], name).headline).toMatch(/no drivers/i)
  })
  it('thin: nobody reliable', () => {
    const t = wetTakeaway([row('AAA', 0.4, 0.3), row('BBB', 0.1, 0.2)], name)
    expect(t.thin).toBe(true)
    expect(t.headline).toContain('Name AAA')
    expect(t.headline).toMatch(/No driver has enough/)
  })
  it('tie', () => {
    const t = wetTakeaway([row('AAA', 0.3), row('BBB', 0.295), row('CCC', 0.1)], name)
    expect(t.headline).toBe('Name AAA and Name BBB are level for the biggest gain in races with rain.')
  })
  it('clear leader, skipping a thin row that is higher', () => {
    const t = wetTakeaway([row('THN', 0.9, 0.2), row('AAA', 0.448), row('BBB', 0.3)], name)
    expect(t.headline).toBe('Name AAA gains the most in races with rain: about 0.45s a lap better against a model teammate than in dry races.')
    expect(t.detail).toMatch(/^Based on 9 races with rain\./)
    expect(t.detail).toContain('only laps with no rain recorded are measured')
  })
  it('nobody positive', () => {
    expect(wetTakeaway([row('AAA', -0.1), row('BBB', -0.3)], name).headline).toMatch(/Nobody does better in races with rain/)
  })
})
