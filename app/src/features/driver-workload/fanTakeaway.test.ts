import { describe, it, expect } from 'vitest'
import { MEASURES, measureLeaders, measuresFor, workloadTakeaway } from './fanTakeaway'
import type { WorkloadRow } from './queries'

const row = (driver_id: string, traffic: number, age: number, cliff: number, push: number, laps = 800): WorkloadRow => ({
  driver_id, avg_dirty_air_share: traffic, avg_stint_age_laps: age, cliff_flag_pct: cliff, avg_push_residual: push, total_laps: laps,
})
const name = (c: string) => `Name ${c}`

describe('workloadTakeaway', () => {
  it('empty', () => {
    expect(workloadTakeaway([], 2025, name).headline).toBe('There is no workload data for 2025 yet.')
  })
  it('thin: nobody has enough laps', () => {
    const t = workloadTakeaway([row('AAA', 0.4, 18, 2, -0.1, 20)], 2025, name)
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/No driver has enough laps/)
  })
  it('one driver tops more measures than anyone else', () => {
    const t = workloadTakeaway([row('AAA', 0.5, 20, 1, 0.1), row('BBB', 0.3, 18, 3, 0.3)], 2025, name)
    // AAA leads traffic and tyre age; BBB leads drop-off and pushing: level, so nobody is named overall.
    expect(t.headline).toBe('No single driver had the heaviest workload in 2025.')
    const u = workloadTakeaway([row('AAA', 0.5, 20, 4, 0.3), row('BBB', 0.3, 18, 3, 0.1)], 2025, name)
    expect(u.headline).toBe('Name AAA topped 4 of the 4 workload measures in 2025.')
    expect(u.detail).toContain('does not measure physical effort')
  })
  it('different leaders: gives the traffic leader as the example', () => {
    const t = workloadTakeaway([row('AAA', 0.473, 16, 1, -0.3), row('BBB', 0.3, 20.5, 1, -0.3), row('CCC', 0.2, 17, 5.7, -0.3), row('DDD', 0.2, 17, 2, -0.02)], 2025, name)
    expect(t.headline).toBe('No single driver had the heaviest workload in 2025.')
    expect(t.detail).toMatch(/^Name AAA spent the most laps close behind another car: 47%, from 800 laps\./)
  })
  it('tie on a measure is not counted as a win and is worded as level', () => {
    const t = workloadTakeaway([row('AAA', 0.4, 20, 5, -0.1), row('BBB', 0.4, 20, 5, -0.1)], 2025, name)
    expect(t.headline).toBe('No single driver had the heaviest workload in 2025.')
    expect(t.detail).toContain('Name AAA and Name BBB were level')
  })
  it('single driver', () => {
    const t = workloadTakeaway([row('AAA', 0.4, 18, 2, -0.1)], 2025, name)
    // Nobody was faster than in their earlier laps, so there is no "hardest pusher" to count.
    expect(t.headline).toBe('Name AAA topped 3 of the 3 workload measures in 2025.')
    expect(t.detail).not.toMatch(/pushed hardest/)
  })
})

describe('measureLeaders', () => {
  it('skips a driver under the lap floor and a missing value', () => {
    const rows = [row('THN', 0.9, 30, 9, 1, 10), row('AAA', Number.NaN, 18, 2, -0.2), row('BBB', 0.2, 17, 1, -0.4)]
    const traffic = measureLeaders(rows)[0].outcome
    expect(traffic.kind).toBe('single')
    if (traffic.kind === 'single') expect(traffic.leader.driver_id).toBe('BBB')
  })
  it('words the pushing measure by direction, including all negative values', () => {
    const push = MEASURES.find((m) => m.key === 'push')!
    expect(push.format(-0.19)).toBe('0.19s slower')
    expect(push.format(0.05)).toBe('0.05s faster')
    expect(push.format(0)).toBe('level')
  })
})

describe('measuresFor', () => {
  it('only talks about pushing when somebody was faster than their earlier laps', () => {
    const push = (v: number) => measuresFor([row('AAA', 0.4, 18, 2, v), row('BBB', 0.3, 17, 1, -0.4)]).find((m) => m.key === 'push')!
    expect(push(0.05).title).toBe('Who pushed hardest compared with their own earlier laps')
    expect(push(-0.01).title).toBe('Whose pace held up best against their own earlier laps')
    expect(push(-0.01).label).toBe('Pace held up')
    expect(push(-0.01).counts).toBe(false)
  })
})
