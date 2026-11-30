import { describe, it, expect } from 'vitest'
import { paceTakeaway, type PaceContext } from './fanTakeaway'
import type { ConstructorPaceEntry } from './transform'

const row = (constructor: string, pace_s: number, half: number | null = 0.1, over: Partial<Omit<ConstructorPaceEntry, 'constructor'>> = {}): ConstructorPaceEntry => ({
  rank: 1, constructor, pace_s, se_s: half, ci_low_s: half === null ? null : pace_s - half,
  ci_high_s: half === null ? null : pace_s + half, observations: 100, races: 20, season: true, ...over,
})
const season: PaceContext = { mode: 'race', season: true, where: 'the 2025 season' }

describe('paceTakeaway', () => {
  it('empty, including rows without an estimate', () => {
    const none = row('McLaren', null as unknown as number, null)
    expect(paceTakeaway([none], season).headline).toBe('There is no car estimate on race pace over the 2025 season yet.')
    expect(paceTakeaway([], season).headline).toMatch(/no car estimate/)
  })

  it('single', () => {
    const t = paceTakeaway([row('McLaren', -1)], season)
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/McLaren is the only team/)
  })

  it('clear', () => {
    const t = paceTakeaway([row('McLaren', -0.99), row('Ferrari', -0.44)], season)
    expect(t.headline).toBe('McLaren had the fastest car on race pace over the 2025 season, about 0.55s a lap clear of Ferrari.')
    expect(t.close).toBe(false)
    expect(t.thin).toBe(false)
  })

  it('clear when every team is slower than the field', () => {
    expect(paceTakeaway([row('McLaren', 0.2, 0.01), row('Ferrari', 0.5, 0.01)], season).headline).toContain('McLaren had the fastest car')
  })

  it('overlapping ranges are too close to call', () => {
    const t = paceTakeaway(
      [row('McLaren', -1.0, 0.2), row('red_bull', -0.8, 0.2), row('Ferrari', -0.2, 0.1)],
      { mode: 'qualifying', season: false, where: 'Monaco' },
    )
    expect(t.close).toBe(true)
    expect(t.headline).toBe('Too close to call in qualifying at Monaco: McLaren and Red Bull.')
    expect(t.detail).toContain("has the best estimate and Red Bull's is 0.20s a lap behind it")
    expect(t.detail).not.toMatch(/ahead|clear of/)
  })

  it('exact tie', () => {
    const t = paceTakeaway([row('McLaren', -1, null), row('Ferrari', -1, null)], season)
    expect(t.close).toBe(true)
    expect(t.headline).toContain('McLaren and Ferrari')
    expect(t.detail).toContain('same best estimate')
  })

  it('no interval below three races is a rough guide', () => {
    const t = paceTakeaway([row('McLaren', -0.9, null, { races: 2 }), row('Ferrari', -0.4, null, { races: 2 })], season)
    expect(t.thin).toBe(true)
    expect(t.detail).toContain('fewer than 3 races')
    expect(t.detail).toContain('rough guide')
  })

  it('no interval on one side of a single race', () => {
    const t = paceTakeaway([row('McLaren', -0.9), row('Ferrari', -0.4, null)], { mode: 'race', season: false, where: 'Monza' })
    expect(t.detail).toContain('There is no likely range here')
  })
})
