import { describe, expect, it } from 'vitest'
import { fmtLapTime } from '../../../replay/core/format'
import { PLAN_TIMES } from '../planTimes'
import { listedTargets, medalFor, medalWon, nextTarget, planTime, targetsFrom, targetsOf } from '../targets'

const T = { bronze: 106, silver: 101, gold: 98 }

describe('targets', () => {
  it('come from the plan: metres over speed, all the way round', () => {
    const plan = { n: 4, step: 100, v: Float32Array.from([10, 20, 20, 40]) }
    expect(planTime(plan)).toBe(22.5)
    expect(targetsOf(plan)).toEqual({ bronze: 23.85, silver: 22.725, gold: 22.05 })
  })

  it('are in order on all 36 tracks', () => {
    const ids = Object.keys(PLAN_TIMES)
    expect(ids).toHaveLength(36)
    for (const id of ids) {
      const t = listedTargets(id)!
      expect(t.gold, id).toBeLessThan(t.silver)
      expect(t.silver, id).toBeLessThan(t.bronze)
    }
    expect(listedTargets('1999_1')).toBeNull()
    expect(listedTargets('constructor')).toBeNull()
  })

  it('give the best medal a lap is worth', () => {
    expect(medalFor(T, null)).toBeNull()
    expect(medalFor(T, NaN)).toBeNull()
    expect(medalFor(T, 106.001)).toBeNull()
    expect(medalFor(T, 106)).toBe('bronze')
    expect(medalFor(T, 101)).toBe('silver')
    expect(medalFor(T, 90)).toBe('gold')
  })

  it('a lap that reads the same as the target earns it, and one that reads slower does not', () => {
    for (let i = 0; i < 400; i++) {
      const t = targetsFrom(60 + i * 0.13777)
      for (const d of [-0.0009, -0.0005, -0.0004, 0, 0.0004, 0.0005, 0.0009]) {
        const lap = t.gold + d
        expect(medalFor(t, lap) === 'gold').toBe(fmtLapTime(lap) <= fmtLapTime(t.gold))
      }
    }
  })

  it('names a medal only when it is new', () => {
    expect(medalWon(T, null, 105)).toBe('bronze')
    expect(medalWon(T, null, 97)).toBe('gold')
    expect(medalWon(T, 105, 104)).toBeNull()
    expect(medalWon(T, 105, 100)).toBe('silver')
    expect(medalWon(T, 97, 100)).toBeNull()
    expect(medalWon(T, null, 120)).toBeNull()
  })

  it('always leave something to aim for, about a second away', () => {
    expect(nextTarget(T, null)).toEqual({ timeS: 106, medal: 'bronze', gapS: null })
    expect(nextTarget(T, 110)).toEqual({ timeS: 109, medal: null, gapS: 1 })
    expect(nextTarget(T, 107.001)).toEqual({ timeS: 106.001, medal: null, gapS: 1 })
    expect(nextTarget(T, 107)).toEqual({ timeS: 106, medal: 'bronze', gapS: 1 })
    expect(nextTarget(T, 106)).toEqual({ timeS: 105, medal: null, gapS: 1 })
    expect(nextTarget(T, 101.62)).toEqual({ timeS: 101, medal: 'silver', gapS: 0.62 })
    expect(nextTarget(T, 98.4)).toEqual({ timeS: 98, medal: 'gold', gapS: 0.4 })
    expect(nextTarget(T, 98)).toEqual({ timeS: 97.5, medal: null, gapS: 0.5 })
  })
})
