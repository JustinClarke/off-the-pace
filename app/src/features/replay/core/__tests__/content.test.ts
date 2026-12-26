import { describe, expect, it } from 'vitest'
import { mergeNotes } from '../content'
import type { Journey, Moment, RaceData } from '../types'

const note = (id: string, t: number, extra: Partial<Moment> = {}): Moment => ({
  id, t, tEnd: t + 5, lap: 1, kind: 'note', title: `Test ${id}`, body: '', drivers: [], importance: 3, origin: 'curated', ...extra,
})
const journey = (id: string, steps: Journey['steps']): Journey => ({ id, title: `Test ${id}`, hook: '', driver: null, kind: 'story', steps, origin: 'curated' })
const race = { moments: [note('data-1', 50, { origin: 'data' })], journeys: [] } as unknown as RaceData

describe('mergeNotes', () => {
  it('adds finished notes in time order and hides drafts', () => {
    const out = mergeNotes(race, { raceId: '2019_12', notes: [note('b', 90), note('a', 10), note('c', 20, { draft: true })], journeys: [] })
    expect(out.moments.map((m) => m.id)).toEqual(['a', 'data-1', 'b'])
  })
  it('keeps the data moment while its replacement is still a draft', () => {
    const out = mergeNotes(race, { raceId: '2019_12', notes: [note('data-1', 50, { draft: true })], journeys: [] })
    expect(out.moments[0].origin).toBe('data')
  })
  it('hides a journey that has no steps', () => {
    const step = { t: 1, tEnd: 2, driver: 'AAA', view: 'map' as const, speed: 1, caption: '' }
    const out = mergeNotes(race, { raceId: '2019_12', notes: [], journeys: [journey('empty', []), journey('ready', [step])] })
    expect(out.journeys.map((j) => j.id)).toEqual(['ready'])
  })
})
