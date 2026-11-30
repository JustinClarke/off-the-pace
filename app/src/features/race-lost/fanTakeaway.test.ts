import { describe, it, expect } from 'vitest'
import { fanRaceDriver, fieldBuckets, raceLostTakeaway, type RaceLostInput } from './fanTakeaway'
import type { RaceLostResult } from './transform'
import type { FinishRow, WinnerGapRow } from './fanQueries'

type Label = 'Fuel' | 'Compound' | 'Constructor' | 'Dirty Air' | 'Driver Skill' | 'Track Noise'
const result = (values: Partial<Record<Label, number | null>>, over: Partial<RaceLostResult> = {}): RaceLostResult => ({
  bars: Object.entries(values).map(([label, value]) => ({ label, value: value ?? null, start: 0, sign: 'positive' as const })),
  totalPaceDelta: 0, closureGap: 0, nLaps: 50, nClosedLaps: 50, ...over,
})
const gap = (parts: Partial<WinnerGapRow>): WinnerGapRow => {
  const g = { winner_id: 'WIN', n_shared: 45, winner_laps: 50, fuel_s: 0, compound_s: 0, constructor_s: 0, dirty_air_s: 0, skill_s: 0, ...parts }
  return { ...g, gap_s: parts.gap_s ?? (g.fuel_s! + g.compound_s! + g.constructor_s! + g.dirty_air_s! + g.skill_s!) }
}
const base = result({ Fuel: 60, Compound: 70, Constructor: -5, 'Dirty Air': 3, 'Driver Skill': 1, 'Track Noise': 200 })
const run = (over: Partial<RaceLostInput>) =>
  raceLostTakeaway({ name: 'Ann', result: base, gap: null, winnerName: 'Win', isWinner: false, ...over })
const second: FinishRow = { driver_id: 'AAA', finish_position: 2, is_classified: true }

describe('raceLostTakeaway', () => {
  it('empty', () => {
    expect(run({ result: result({ Fuel: null }, { nLaps: 0 }) }).view).toBe('empty')
    expect(run({ result: result({ Fuel: null }) }).headline).toMatch(/no counted laps for Ann/)
  })
  it('most of the gap', () => {
    const t = run({ gap: gap({ constructor_s: 8, compound_s: 2 }), finish: second })
    expect(t.headline).toBe("Most of the time Ann lost to Win came from the car: about 8.0s, in the model's split.")
    expect(t.detail).toContain('Ann finished 2nd; Win won.')
    expect(t.detail).toContain('10.0s slower')
    expect(t.detail).toContain('not the finishing gap')
  })
  it('largest part bigger than the gap: never says "most of", names what offset it', () => {
    const t = run({ gap: gap({ skill_s: 47.5, constructor_s: -32.9, compound_s: -7.9 }) })
    expect(t.headline).toBe("The driver part cost Ann the most against Win: about 47.5s, in the model's split.")
    expect(t.detail).toContain('The car (32.9s) and the tyres (7.9s) went the other way.')
  })
  it('largest part under half of the gap', () => {
    const t = run({ gap: gap({ skill_s: 4, constructor_s: 3, compound_s: 3, dirty_air_s: 2 }) })
    expect(t.headline).toMatch(/^The driver part cost Ann the most/)
  })
  it('tie', () => {
    const t = run({ gap: gap({ skill_s: 5, constructor_s: 5.01 }) })
    expect(t.headline).toBe("The car and the driver part cost Ann about equally against Win: about 5.0s each, in the model's split.")
  })
  it('not slower than the winner on compared laps', () => {
    const t = run({ gap: gap({ skill_s: -15 }) })
    expect(t.headline).toBe("On the 45 laps compared, Ann was about 15.0s faster than Win, so the model's split finds no time lost there.")
    expect(run({ gap: gap({}) }).headline).toMatch(/was level with Win/)
  })
  it('thin: under half the winner laps', () => {
    const t = run({ gap: gap({ compound_s: 4, n_shared: 5 }), finish: { driver_id: 'AAA', finish_position: 18, is_classified: false } })
    expect(t.thin).toBe(true)
    expect(t.headline).toBe("Only a hint, from 5 laps: most of the time Ann lost to Win came from the tyres: about 4.0s, in the model's split.")
    expect(t.detail).toContain('was not classified')
  })
  it('winner: field comparison, track noise never leads', () => {
    const t = run({ isWinner: true, name: 'Win' })
    expect(t.view).toBe('field')
    expect(t.headline).toBe("Win won. The tyres were Win's biggest time cost: about 70.0s, in the model's split.")
  })
  it('no shared laps: field comparison, with a tie and an all-negative case', () => {
    expect(run({ gap: null }).detail).toMatch(/no lap to compare/)
    expect(run({ result: result({ Fuel: 10, Compound: 10 }) }).headline).toMatch(/Fuel load and the tyres cost Ann about the same/)
    expect(run({ result: result({ Constructor: -3, 'Driver Skill': -9 }) }).headline).toMatch(/no part that cost Ann time/)
  })
})

describe('fanRaceDriver', () => {
  const finish: FinishRow[] = [
    { driver_id: 'WIN', finish_position: 1, is_classified: true },
    { driver_id: 'SEC', finish_position: 2, is_classified: true },
  ]
  const opts = { picked: '', favourite: null, available: ['ALB', 'SEC', 'WIN'], finish, finishPending: false }
  it('pick, then favourite, then runner-up, then first', () => {
    expect(fanRaceDriver({ ...opts, picked: 'WIN', favourite: 'ALB' })).toBe('WIN')
    expect(fanRaceDriver({ ...opts, picked: 'ZZZ', favourite: 'ALB' })).toBe('ALB')
    expect(fanRaceDriver(opts)).toBe('SEC')
    expect(fanRaceDriver({ ...opts, finish: [] })).toBe('ALB')
  })
  it('waits for the finishing order, and is empty with no drivers', () => {
    expect(fanRaceDriver({ ...opts, finishPending: true })).toBe('')
    expect(fanRaceDriver({ ...opts, available: [] })).toBe('')
  })
  it('maps the page labels to buckets', () => {
    expect(fieldBuckets(base).map((b) => b.label)).toEqual(['Fuel', 'Tyres', 'Car', 'Dirty air', 'Driver', 'Track noise'])
  })
})
