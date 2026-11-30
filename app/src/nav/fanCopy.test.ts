import { describe, it, expect } from 'vitest'
import { shippedRoutes } from './assistantTools'
import { pillars } from './pillars'
import { FAN_GROUPS, fanPillars, fanRoutes } from './fanCopy'
import { breadcrumbsFor } from './breadcrumbs'
import { searchEntries } from './searchIndex'

const BANNED = /pure skill|pure pace|really fastest|\bproves?\b|\bcauses?\b/i

describe('fan copy', () => {
  it('covers every shipped route with a title and hook', () => {
    for (const r of shippedRoutes) {
      const c = fanRoutes[r.path]
      expect(c, `no fan copy for ${r.path}`).toBeDefined()
      expect(c.title.length).toBeGreaterThan(3)
      expect(c.hook.length).toBeGreaterThan(10)
    }
  })
  it('covers every pillar and places each in exactly one group (or home)', () => {
    const grouped = FAN_GROUPS.flatMap((g) => g.pillars)
    for (const p of pillars) {
      expect(fanPillars[p.id], `no fan copy for pillar ${p.id}`).toBeDefined()
      if (p.id !== 'home') expect(grouped.filter((id) => id === p.id), p.id).toHaveLength(1)
    }
    for (const id of grouped) expect(pillars.some((p) => p.id === id)).toBe(true)
  })
  it('respects the honesty rule', () => {
    const all = [...Object.values(fanPillars).flatMap((c) => [c.label, c.title, c.hook]), ...Object.values(fanRoutes).flatMap((c) => [c.title, c.hook])]
    for (const t of all) expect(t).not.toMatch(BANNED)
  })
  it('search entries carry fan titles', () => {
    for (const e of searchEntries) expect(e.fanTitle).toBe(fanRoutes[e.path].title)
  })
  it('breadcrumbs use the mode label', () => {
    expect(breadcrumbsFor('/drivers/wet-race').map((c) => c.label)).toEqual(['Home', 'Drivers', 'Wet-Race Specialist'])
    expect(breadcrumbsFor('/drivers/wet-race', 'fan').map((c) => c.label)).toEqual(['Home', 'Drivers', "Who's the Rain King?"])
    expect(breadcrumbsFor('/lap-decomposition/waterfall', 'fan')[1].label).toBe('Where the time goes')
  })
})
