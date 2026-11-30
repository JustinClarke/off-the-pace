import { describe, it, expect } from 'vitest'
import { partyTakeaway } from './fanTakeaway'
import type { ModeLabel, PartyModeEntry } from './transform'

const entry = (constructor: string, delta_s: number | null, mode: ModeLabel | null): PartyModeEntry => ({
  constructor, delta_s, mode, race_pace_s: 0, quali_pace_s: 0, delta_se_s: null, delta_ci_low_s: null,
  delta_ci_high_s: null, delta_ci_covers_zero: null, race_obs: 100, quali_obs: 10, races_n: 20,
})
const where = 'in the 2025 season'

describe('partyTakeaway', () => {
  it('empty', () => {
    expect(partyTakeaway([], where, true).headline).toMatch(/^No team has both/)
    expect(partyTakeaway([entry('ferrari', null, null)], where, true).headline).toMatch(/^No team has both/)
  })

  it('thin: nothing can be judged', () => {
    const t = partyTakeaway([entry('ferrari', -0.5, null)], where, true)
    expect(t.thin).toBe(true)
    expect(t.detail).toContain('at least 3 races')
    expect(t.headline).not.toContain('Ferrari')
  })

  it('no clear party team: the biggest lean is too close to call', () => {
    const t = partyTakeaway([entry('ferrari', -0.4, 'no_clear_gap'), entry('mclaren', 0.3, 'race')], where, true)
    expect(t.headline).toMatch(/^No party to report/)
    expect(t.detail).toContain('Ferrari leans furthest toward qualifying, but not clearly enough to call.')
    expect(t.detail).toContain('McLaren, about 0.30s a lap stronger on race day')
  })

  it('no lean toward qualifying at all', () => {
    expect(partyTakeaway([entry('ferrari', 0.05, 'no_clear_gap')], where, true).detail).not.toContain('leans')
  })

  it('tie', () => {
    const t = partyTakeaway([entry('ferrari', -0.401, 'party'), entry('red_bull', -0.399, 'party')], where, true)
    expect(t.headline).toBe('Ferrari and Red Bull share the party crown in the 2025 season.')
  })

  it('clear leader, ignoring a bigger gap that is too noisy to call', () => {
    const t = partyTakeaway(
      [entry('williams', -0.9, 'no_clear_gap'), entry('ferrari', -0.32, 'party'), entry('red_bull', -0.2, 'party')],
      where, true,
    )
    expect(t.headline).toBe('Ferrari turns it up the most for qualifying in the 2025 season.')
    expect(t.detail).toMatch(/^About 0.32s a lap stronger/)
  })

  it('single party team', () => {
    expect(partyTakeaway([entry('alpine', -0.25, 'party')], 'at Monza', false).headline).toBe(
      'Alpine turns it up the most for qualifying at Monza.',
    )
  })
})
