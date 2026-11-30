import { describe, it, expect } from 'vitest'
import { affinityTakeaway, bestAndWorst, defaultDriver, strongestDriver } from './fanTakeaway'
import { possessive, shortCircuit } from './circuitNames'
import type { CircuitAffinityRow } from './queries'

const row = (circuit: string, affinity: number, n_obs = 4, driver_id = 'AAA'): CircuitAffinityRow => ({
  driver_id, circuit_id: circuit, circuit_name: circuit, affinity_vs_driver_mean_s: affinity,
  global_driver_mean_s: 0, n_obs, seasons_observed_n: n_obs, affinity_confidence: n_obs / (n_obs + 5),
})

describe('affinityTakeaway', () => {
  it('empty', () => {
    expect(affinityTakeaway([], 'Ann').headline).toMatch(/no tracks to compare/i)
  })

  it('thin: no track with enough visits', () => {
    const t = affinityTakeaway([row('Spa', -0.3, 1), row('Monza', 0.1, 1)], 'Ann')
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/not visited any track often enough/)
  })

  it('single track cannot be called the best', () => {
    const t = affinityTakeaway([row('Spa', -0.3)], 'Ann')
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/Only one track/)
  })

  it('clear best: a negative affinity is a gain', () => {
    const t = affinityTakeaway([row('Monza', 0.4), row('Circuit de Spa-Francorchamps', -0.565), row('Monaco', -0.2)], 'Ann')
    expect(t.headline).toBe("Ann's best track is Spa: about 0.56s a lap better than their own usual form.")
    expect(t.detail).toMatch(/^Based on 4 visits\./)
  })

  it('tie', () => {
    const t = affinityTakeaway([row('Spa', -0.3), row('Monza', -0.295), row('Monaco', 0.1)], 'Ann')
    expect(t.headline).toContain('Spa and Monza')
    expect(t.headline).toContain('too close to separate')
  })

  it('every track worse than usual', () => {
    expect(affinityTakeaway([row('Spa', 0.1), row('Monza', 0.3)], 'Ann').headline).toMatch(/no track that stands out/)
  })
})

describe('bestAndWorst', () => {
  it('keeps five a side without overlap, and drops level tracks', () => {
    const rows = [
      ...[1, 2, 3, 4, 5, 6].map((i) => row(`good${i}`, -i / 10)),
      ...[1, 2, 3, 4, 5, 6].map((i) => row(`bad${i}`, i / 10)),
      row('level', 0.001),
    ]
    const { best, worst } = bestAndWorst(rows)
    expect(best.map((r) => r.circuit_id)).toEqual(['good6', 'good5', 'good4', 'good3', 'good2'])
    expect(worst.map((r) => r.circuit_id)).toEqual(['bad2', 'bad3', 'bad4', 'bad5', 'bad6'])
  })

  it('does not label a better track as worst when there are few', () => {
    const { best, worst } = bestAndWorst([row('a', -0.2), row('b', -0.1)])
    expect(best).toHaveLength(2)
    expect(worst).toEqual([])
  })
})

describe('driver default', () => {
  const rows = [row('Spa', -0.2, 4, 'AAA'), row('Spa', -0.6, 4, 'BBB'), row('Spa', 0.9, 4, 'CCC')]

  it('strongest single better-than-usual figure', () => {
    expect(strongestDriver(rows)).toBe('BBB')
    expect(strongestDriver([])).toBeNull()
  })

  it('picked, then favourite, then strongest', () => {
    expect(defaultDriver(rows, 'CCC', 'AAA')).toBe('CCC')
    expect(defaultDriver(rows, '', 'AAA')).toBe('AAA')
    expect(defaultDriver(rows, '', 'ZZZ')).toBe('BBB')
  })
})

describe('names', () => {
  it('shortens known circuits and passes unknown ones through', () => {
    expect(shortCircuit('Circuit de Monaco')).toBe('Monaco')
    expect(shortCircuit('New Ring')).toBe('New Ring')
  })

  it('possessive', () => {
    expect(possessive('Williams')).toBe("Williams'")
    expect(possessive('Ferrari')).toBe("Ferrari's")
  })
})
