import { describe, it, expect } from 'vitest'
import { chargePerLap, dirtyAirTakeaway } from './fanTakeaway'
import type { DirtyAirResult } from './transform'

const row = (driver_id: string, taxed: number, total = taxed * 0.331, laps = 52): DirtyAirResult => ({
  rank: 1, driver_id, total_dirty_air_cost_s: total, avg_tax_s: total / laps, taxed_laps: taxed, total_laps: laps,
})
const name = (c: string) => `Name ${c}`

describe('dirtyAirTakeaway', () => {
  it('empty', () => {
    expect(dirtyAirTakeaway([], name).headline).toMatch(/no dirty-air figures/i)
  })
  it('nobody charged', () => {
    expect(dirtyAirTakeaway([row('AAA', 0), row('BBB', 0)], name).headline).toMatch(/charges no driver/)
  })
  it('thin: a single driver', () => {
    const t = dirtyAirTakeaway([row('AAA', 10)], name)
    expect(t.thin).toBe(true)
    expect(t.headline).toBe('Only Name AAA has a figure here: about 3.3s lost behind other cars.')
  })
  it('tie, with float noise', () => {
    const t = dirtyAirTakeaway([row('AAA', 32, 10.592), row('BBB', 32, 10.591999999999997), row('CCC', 3)], name)
    expect(t.headline).toBe('Name AAA and Name BBB lost the most behind other cars: about 10.6s each over the race.')
  })
  it('many-way tie names everyone in the detail', () => {
    const t = dirtyAirTakeaway(['AAA', 'BBB', 'CCC', 'DDD'].map((c) => row(c, 5)), name)
    expect(t.headline).toMatch(/^4 drivers are level/)
    expect(t.detail).toContain('Name DDD')
  })
  it('clear leader with the margin in laps', () => {
    const t = dirtyAirTakeaway([row('BBB', 37), row('AAA', 39)], name)
    expect(t.headline).toBe('Name AAA lost the most behind other cars: about 12.9s over the race.')
    expect(t.detail).toMatch(/^Charged on 39 of 52 scored laps, 2 laps more than Name BBB \(next\)\./)
  })
  it('clear leader on the same lap count falls back to seconds', () => {
    const t = dirtyAirTakeaway([row('AAA', 10, 4), row('BBB', 10, 3)], name)
    expect(t.detail).toContain('Name BBB is next with about 3.0s')
  })
})

describe('chargePerLap', () => {
  it('reads the fixed charge from the data', () => {
    expect(chargePerLap([row('AAA', 39), row('BBB', 0), row('CCC', 2)])).toBeCloseTo(0.331, 3)
  })
  it('is null when nobody was charged', () => {
    expect(chargePerLap([row('AAA', 0)])).toBeNull()
  })
})
