import { describe, it, expect } from 'vitest'
import { championshipTakeaway, movedLabel, placesMoved, sharedRank } from './fanTakeaway'
import type { ChampionshipEntry } from './transform'

const row = (driver: string, ghostPoints: number, actualPoints: number, racesCounted = 20): ChampionshipEntry => ({
  driver, ghostPoints, actualPoints, delta: ghostPoints - actualPoints, racesCounted, avgConfidence: 0.6, ghostRank: 1, actualRank: 1,
})
const name = (c: string) => `Name ${c}`
const ctx = { team: 'Ferrari', season: 2025, coverageWarning: false }

describe('championshipTakeaway', () => {
  it('empty', () => {
    expect(championshipTakeaway([], ctx, name).headline).toBe('No driver could be modelled in the 2025 Ferrari.')
  })

  it('clear champion, different top scorer on real finishes', () => {
    const t = championshipTakeaway([row('AAA', 359, 200), row('BBB', 243, 340)], ctx, name)
    expect(t.headline).toBe('Put one at a time in the 2025 Ferrari, Name AAA scores the most in the model.')
    expect(t.detail).toBe(
      'About 359 points, 116 more than Name BBB. On real finishes in the races counted, Name BBB scored the most (not the official standings).',
    )
    expect(t.detail).not.toMatch(/real champion/i)
  })

  it('same driver tops real finishes', () => {
    expect(championshipTakeaway([row('AAA', 300, 350), row('BBB', 200, 100)], ctx, name).detail).toContain('Name AAA also scored the most')
  })

  it('says nothing about real finishes when they are not in the data', () => {
    const t = championshipTakeaway([row('AAA', 30, 0), row('BBB', 20, 0)], ctx, name)
    expect(t.detail).not.toMatch(/real finishes/)
  })

  it('tie', () => {
    const t = championshipTakeaway([row('AAA', 2, 100), row('BBB', 2, 405), row('CCC', 0, 20)], ctx, name)
    expect(t.headline).toBe('Put one at a time in the 2025 Ferrari, Name AAA and Name BBB score the same in the model.')
    expect(t.detail).toContain('about 2 points')
  })

  it('single driver is flagged', () => {
    const t = championshipTakeaway([row('AAA', 50, 40)], ctx, name)
    expect(t.thin).toBe(true)
    expect(t.detail).toContain('nobody to compare against')
  })

  it('says when the leader rests on fewer races than the runner-up, and flags a short one', () => {
    const t = championshipTakeaway([row('AAA', 19, 10, 12), row('BBB', 17, 30, 16)], ctx, name)
    expect(t.detail).toContain('Races counted differ (12 for Name AAA, 16 for Name BBB), so the totals are not like for like.')
    expect(t.thin).toBe(true)
  })

  it('thin coverage', () => {
    const t = championshipTakeaway([row('AAA', 50, 40, 8), row('BBB', 20, 30, 8)], { ...ctx, coverageWarning: true }, name)
    expect(t.thin).toBe(true)
    expect(t.detail).toContain('Fewer than 15 races')
  })

  it('nobody scores', () => {
    expect(championshipTakeaway([row('AAA', 0, 40), row('BBB', 0, 30)], ctx, name).headline).toBe(
      'In the 2025 Ferrari, the model has no driver scoring a point.',
    )
  })
})

describe('places moved', () => {
  const rows = [row('AAA', 100, 10), row('BBB', 50, 100), row('CCC', 50, 100), row('DDD', 0, 50)]
  it('shares places between equal totals', () => {
    expect(sharedRank([100, 50, 50, 0], 50)).toBe(2)
    expect(placesMoved(rows, rows[0])).toBe(3)
    expect(placesMoved(rows, rows[1])).toBe(-1)
    expect(placesMoved(rows, rows[2])).toBe(-1)
  })
  it('is withheld for a driver with no model points', () => {
    expect(placesMoved(rows, rows[3])).toBeNull()
  })
  it('words the move', () => {
    expect(movedLabel(3)).toBe('up 3 places')
    expect(movedLabel(-1)).toBe('down 1 place')
    expect(movedLabel(0)).toBe('same place')
    expect(movedLabel(null)).toBe('no points in this car')
  })
})
