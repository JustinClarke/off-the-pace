import { describe, it, expect } from 'vitest'
import { bestAndWorst, defaultTeam, eventName, teamTrackTakeaway, trackLabel } from './fanTakeaway'
import type { CircuitInteractionRow } from './queries'

const row = (key: string, v: number, n_races = 4, constructor_id = 'Ferrari', circuit_name = key): CircuitInteractionRow => ({
  constructor_id, circuit_key: key, circuit_name, avg_interaction_s: v, n_races,
})

describe('teamTrackTakeaway', () => {
  it('empty', () => {
    expect(teamTrackTakeaway([], 'Ferrari').headline).toMatch(/no tracks to compare/i)
  })

  it('thin: no track with enough races', () => {
    const t = teamTrackTakeaway([row('a', -0.3, 1), row('b', 0.1, 1)], 'Ferrari')
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/often enough/)
  })

  it('single track', () => {
    const t = teamTrackTakeaway([row('a', -0.3)], 'Ferrari')
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/Only one track/)
  })

  it('clear: a negative figure is a gain', () => {
    const t = teamTrackTakeaway(
      [row('b', 0.2), row('belgian_grand_prix', -0.239, 7, 'Ferrari', 'Circuit de Spa-Francorchamps')],
      'Ferrari',
    )
    expect(t.headline).toBe("Ferrari's strongest track is Spa.")
    expect(t.detail).toMatch(/^About 0\.24s a lap quicker there than the team's usual form, across 7 races\./)
  })

  it('tie', () => {
    const t = teamTrackTakeaway([row('a', -0.2), row('b', -0.195), row('c', 0.1)], 'Williams')
    expect(t.headline).toBe("Williams' strongest tracks are a and b: too close to separate.")
  })

  it('every track slower than usual', () => {
    expect(teamTrackTakeaway([row('a', 0.1), row('b', 0.3)], 'Ferrari').headline).toMatch(/no track that stands out/)
  })
})

describe('track labels', () => {
  it('adds the event name only when a venue repeats for the team', () => {
    const a = row('mexican_grand_prix', -0.1, 4, 'Ferrari', 'Autodromo Hermanos Rodriguez')
    const b = row('mexico_city_grand_prix', 0.1, 4, 'Ferrari', 'Autodromo Hermanos Rodriguez')
    expect(trackLabel(a, [a, b])).toBe('Mexico City (Mexican Grand Prix)')
    expect(trackLabel(a, [a])).toBe('Mexico City')
    expect(eventName('abu_dhabi_grand_prix')).toBe('Abu Dhabi Grand Prix')
  })
})

describe('picks', () => {
  it('default team holds the largest single advantage', () => {
    const rows = [row('a', -0.1, 4, 'Ferrari'), row('b', -0.3, 4, 'Williams'), row('c', 0.9, 4, 'Haas F1 Team')]
    expect(defaultTeam(rows, '')).toBe('Williams')
    expect(defaultTeam(rows, 'Ferrari')).toBe('Ferrari')
    expect(defaultTeam(rows, 'Gone')).toBe('Williams')
    expect(defaultTeam([], '')).toBeNull()
  })

  it('five a side without overlap', () => {
    const { best, worst } = bestAndWorst([...[1, 2, 3, 4, 5, 6].map((i) => row(`g${i}`, -i / 10)), row('bad', 0.2), row('level', 0.001)])
    expect(best).toHaveLength(5)
    expect(best[0].circuit_key).toBe('g6')
    expect(worst.map((r) => r.circuit_key)).toEqual(['bad'])
  })
})
