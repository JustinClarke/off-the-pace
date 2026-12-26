import { describe, expect, it } from 'vitest'
import { makeFixture } from '../../core/__tests__/fixture'
import { createEngine } from '../../core/engine'
import { flagWords } from '../result'

const { race, positions } = makeFixture()
const withResult = (finish: Record<string, number>, extra: Partial<Record<string, { status?: string; retiredT?: number }>> = {}) =>
  createEngine({ ...race, drivers: race.drivers.map((d) => ({ ...d, finish: finish[d.code], ...extra[d.code] })) }, positions)
type E = ReturnType<typeof withResult>
const row = (e: E, code: string, t: number) => e.order(t).find((r) => r.code === code)!

describe('after the flag', () => {
  // AAA crosses the line first, BBB second. The made-up result turns them round.
  const e = withResult({ AAA: 2, BBB: 1, CCC: 3, DDD: 4 })
  const late = e.officialT + 1
  it('says who won only once the result is official', () => {
    expect(flagWords(e, row(e, 'AAA', 251), false).verb).toBe('crosses the line 1st')
    expect(flagWords(e, row(e, 'BBB', late), true)).toEqual({ verb: 'wins', place: '1st', note: 'Crossed the line 2nd' })
    expect(flagWords(e, row(e, 'AAA', late), true)).toEqual({ verb: '2nd', place: '2nd', note: 'Crossed the line 1st' })
    const plain = withResult({ AAA: 1, BBB: 2, CCC: 3, DDD: 4 })
    expect(flagWords(plain, row(plain, 'AAA', 251), false).verb).toBe('crosses the line 1st')
  })
  it('shows no gap where the road disagrees with the result', () => expect(row(e, 'AAA', late).gapLeader).toBeNull())
})

describe('disqualified', () => {
  // The source lists the car as stopped when its data ends, long after it took the flag.
  const e = withResult({ AAA: 1, BBB: 4, CCC: 2, DDD: 3 }, { BBB: { status: 'Disqualified', retiredT: 319 } })
  it('takes the flag in its place on the road, then drops in the result', () => {
    expect(e.finishT('BBB')).not.toBeNull()
    expect(e.order(270).map((r) => r.code).slice(0, 2)).toEqual(['AAA', 'BBB'])
    expect(row(e, 'BBB', 319.5)).toMatchObject({ pos: 4, retired: false })
    expect(flagWords(e, row(e, 'BBB', 319.5), true)).toMatchObject({ verb: 'disqualified', note: 'Crossed the line 2nd' })
  })
})
