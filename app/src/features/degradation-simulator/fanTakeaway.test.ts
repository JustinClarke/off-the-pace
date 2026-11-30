import { describe, it, expect } from 'vitest'
import { lapsToCliff, modelStatus, simulatorTakeaway } from './fanTakeaway'
import type { LaptimePoint, SimulatorResult } from './transform'

const curve: LaptimePoint[] = [{ x: 1, net: 90, ref: 88, fuel: 2, tyre: 0, p10: 89, p90: 91 }]
const result = (over: Partial<SimulatorResult> = {}) => ({
  cliffOnsetLap: 20.2, stintLength: 25, currentLap: 12, laptimeCurve: curve,
  remainingLifeLaps: 14.3, remainingLifeP10: 9, remainingLifeP90: 22, lifeCappedAtFlag: false, ...over,
}) as SimulatorResult

describe('simulatorTakeaway', () => {
  it('empty: nothing computed yet', () => {
    const t = simulatorTakeaway(result({ laptimeCurve: [], cliffOnsetLap: 0 }), 'loading')
    expect(t.headline).toMatch(/Working out/)
  })
  it('no estimate', () => {
    expect(simulatorTakeaway(result({ cliffOnsetLap: 0 }), 'offline').headline).toMatch(/no cliff estimate/)
  })
  it('cliff ahead, with the laps-left range kept separate from the cliff lap', () => {
    const t = simulatorTakeaway(result(), 'ready')
    expect(t.headline).toBe('Cliff expected around lap 20 (estimate).')
    expect(t.headline).not.toMatch(/range/)
    expect(t.detail).toContain('about 8 laps before')
    expect(t.detail).toContain('laps left in this stint after lap 12 at about 14 (likely range 9 to 22)')
  })
  it('at the cliff', () => {
    expect(simulatorTakeaway(result({ currentLap: 20 }), 'offline').detail).toContain('the cliff is about now')
  })
  it('past the cliff', () => {
    expect(simulatorTakeaway(result({ currentLap: 23 }), 'offline').detail).toContain('past that point')
  })
  it('beyond the stint', () => {
    const t = simulatorTakeaway(result({ cliffOnsetLap: 28 }), 'offline')
    expect(t.headline).toBe('No cliff expected in this 25-lap stint (estimate).')
    expect(t.detail).toContain('around lap 28')
    expect(simulatorTakeaway(result({ cliffOnsetLap: 25 }), 'offline').detail).toContain('right at the end')
  })
  it('capped at the flag, collapsed range', () => {
    const t = simulatorTakeaway(result({ lifeCappedAtFlag: true, remainingLifeLaps: 13, remainingLifeP10: 13, remainingLifeP90: 13 }), 'ready')
    expect(t.detail).toContain('reach the chequered flag, 13 laps after lap 12.')
  })
  it('says when the second model is loading or missing', () => {
    expect(simulatorTakeaway(result(), 'loading').detail).toContain('still loading')
    expect(simulatorTakeaway(result(), 'offline').detail).toContain('not available')
  })
})

describe('helpers', () => {
  it('lapsToCliff', () => {
    expect(lapsToCliff(result())).toBe(8)
    expect(lapsToCliff(result({ laptimeCurve: [] }))).toBeNull()
  })
  it('modelStatus', () => {
    expect(modelStatus(0, null, true)).toBe('loading')
    expect(modelStatus(25, null, true)).toBe('ready')
    expect(modelStatus(25, new Error('x'), false)).toBe('offline')
    expect(modelStatus(0, null, false)).toBe('offline')
  })
})
