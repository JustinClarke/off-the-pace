import { describe, it, expect } from 'vitest'
import { search, searchEntries, missingSearchPaths, staleSearchPaths, suggestions, editDistance } from './searchIndex'
import { shippedPaths } from './assistantTools'

const top3 = (q: string) => search(q, 3).map((h) => h.entry.path)

describe('search index coverage', () => {
  it('has an entry for every shipped path (add one to searchIndex.ts when shipping a route)', () => {
    expect(missingSearchPaths()).toEqual([])
    const indexed = new Set(searchEntries.map((e) => e.path))
    for (const p of shippedPaths) expect(indexed.has(p), `no search entry for ${p}`).toBe(true)
  })
  it('has no stale entries for unshipped routes', () => {
    expect(staleSearchPaths()).toEqual([])
  })
  it('every entry has a description and keywords, and suggestions resolve', () => {
    for (const e of searchEntries) {
      expect(e.description.length).toBeGreaterThan(10)
      expect(e.keywords.length).toBeGreaterThan(0)
    }
    expect(suggestions().length).toBeGreaterThanOrEqual(6)
  })
})

describe('search ranking', () => {
  const cases: [string, string[]][] = [
    ["who's the best in the wet", ['/drivers/wet-race']],
    ['rain', ['/drivers/wet-race']],
    ['pit stops', ['/tyre-strategy/pit-gantt']],
    ['undercut', ['/tyre-strategy/pit-gantt']],
    ['safety car', ['/race-craft/race-control']],
    ['VSC', ['/race-craft/race-control']],
    ['red flag', ['/race-craft/race-control']],
    ['tyres dying', ['/tyre-strategy/survival']],
    ['tires dying', ['/tyre-strategy/survival']],
    ['tyre deg', ['/tyre-strategy/degradation']],
    ['car vs driver', ['/ghost-car/standings', '/ghost-car', '/lap-decomposition/waterfall']],
    ['hamilton vs russell', ['/drivers/synthetic-teammate', '/drivers/quali-vs-race', '/drivers']],
    ['ferrari', ['/constructors/structural', '/constructors', '/constructors/circuits']],
    ['dirty air', ['/aero/dirty-air', '/aero/lap-map']],
    ['qualifying', ['/drivers/quali-vs-race']],
    ['sql', ['/query']],
    ['predict', ['/ml/blind-test', '/ml/simulator', '/ml/metrics']],
    ['sectors', ['/lap-decomposition/sectors']],
    ['consistency', ['/drivers/consistency']],
  ]
  for (const [q, expected] of cases) {
    it(`"${q}" finds ${expected[0]} in the top 3`, () => {
      const got = top3(q)
      expect(got.some((p) => expected.includes(p)), `got ${got.join(', ')}`).toBe(true)
    })
  }

  it('puts an exact label first', () => {
    expect(top3('Pit Strategy Gantt')[0]).toBe('/tyre-strategy/pit-gantt')
    expect(top3('wet-race specialist')[0]).toBe('/drivers/wet-race')
  })
  it('tolerates typos', () => {
    expect(top3('degredation')).toContain('/tyre-strategy/degradation')
    expect(top3('safty car')).toContain('/race-craft/race-control')
    expect(top3('consistancy')).toContain('/drivers/consistency')
  })
  it('handles plurals and UK/US spelling', () => {
    expect(top3('tire')[0].startsWith('/tyre-strategy')).toBe(true)
    expect(top3('colourful')[0]).toBe('/tyre-strategy/party-mode')
  })
  it('returns nothing for gibberish and empty input', () => {
    expect(search('')).toEqual([])
    expect(search('zzzqqxx')).toEqual([])
  })
  it('edit distance counts a transposition as one', () => {
    expect(editDistance('qeury', 'query')).toBe(1)
  })
})
