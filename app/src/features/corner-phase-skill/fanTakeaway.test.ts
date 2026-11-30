import { describe, it, expect } from 'vitest'
import { PHASES, cornerGap, cornerTakeaway, rankPhase } from './fanTakeaway'
import type { CornerPhaseResult } from './transform'

const row = (driver_id: string, braking: number | null, mid: number | null, exit: number | null): CornerPhaseResult => ({
  rank: 1, driver_id,
  braking_skill_s: braking ?? -9, mid_corner_skill_s: mid ?? -9, exit_skill_s: exit ?? -9,
  braking_skill_z: braking as number, mid_corner_skill_z: mid as number, exit_skill_z: exit as number,
  corner_skill_index: 0, mapped_corners: 300,
})
const name = (c: string) => `Name ${c}`

describe('cornerTakeaway', () => {
  it('empty', () => {
    expect(cornerTakeaway([], 2025, name).headline).toBe('There is no clear corner leader to name for 2025.')
  })
  it('thin: every phase score withheld', () => {
    expect(cornerTakeaway([row('AAA', null, null, null)], 2025, name).headline).toMatch(/no clear corner leader/)
  })
  it('a different leader in each phase', () => {
    const rows = [row('AAA', -0.1, 0, 0), row('BBB', 0, -0.1, 0), row('CCC', 0, 0, -0.19)]
    expect(cornerTakeaway(rows, 2025, name).headline).toBe(
      'Against their own teammates in 2025, Name AAA was best on the way into corners, Name BBB was best at the apex and Name CCC was best on the way out.',
    )
  })
  it('one driver leads all three', () => {
    expect(cornerTakeaway([row('AAA', -0.1, -0.1, -0.1), row('BBB', 0.1, 0.1, 0.1)], 2025, name).headline).toBe(
      'Against their own teammates in 2025, Name AAA was best in all three parts of a corner.',
    )
  })
  it('tie at the shown precision', () => {
    const rows = [row('AAA', -0.1001, -0.2, -0.2), row('BBB', -0.1004, 0, 0)]
    expect(cornerTakeaway(rows, 2025, name).headline).toContain('Name AAA and Name BBB were level as best on the way into corners')
  })
  it('names the phases without a leader (nobody quicker)', () => {
    const t = cornerTakeaway([row('AAA', -0.1, 0.02, null)], 2025, name)
    expect(t.headline).toBe('Against their own teammates in 2025, Name AAA was best on the way into corners.')
    expect(t.detail).toContain('No leader is named at the apex and on the way out.')
  })
})

describe('rankPhase and cornerGap', () => {
  it('leaves out a driver whose phase score is withheld, even with raw seconds', () => {
    const ranked = rankPhase([row('THN', 0, 0, null), row('AAA', 0, 0, 0.05), row('BBB', 0, 0, -0.05)], PHASES[2])
    expect(ranked.map((r) => r.driver_id)).toEqual(['BBB', 'AAA'])
  })
  it('words the direction', () => {
    expect(cornerGap(-0.1013)).toBe('0.101s quicker')
    expect(cornerGap(0.02)).toBe('0.020s slower')
    expect(cornerGap(0.0001)).toBe('level')
  })
})
