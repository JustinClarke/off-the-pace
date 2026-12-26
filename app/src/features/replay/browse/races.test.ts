import { describe, expect, it } from 'vitest'
import type { DriverInfo, RaceIndexEntry, WeatherRow } from '../core/types'
import {
  conditions, defaultDriver, featuredRace, formatDate, formatDuration, gridHint, gridLayout, groupBySeason, isDense, journeySeconds,
  parseLast, raceTags, searchRaces, smooth, watchPath,
} from './races'

const race = (o: Partial<RaceIndexEntry>): RaceIndexEntry => ({
  raceId: '2019_12', season: 2019, round: 12, name: 'Hungarian Grand Prix', circuit: 'Hungaroring', country: 'Hungary',
  date: '2019-08-04', laps: 70, durationS: 5700, outline: 'M0 0L10 0L10 10Z', wet: false, safetyCars: 0, redFlags: 0, bytes: 1, ...o,
})
const driver = (code: string, grid: number | null): DriverInfo => ({
  code, number: 1, name: code, team: 'T', teamId: 't', color: '#112233', grid, finish: 1, status: '', points: 0, retiredT: null, hasTelemetry: true,
})
const RACES = [
  race({}),
  race({ raceId: '2021_19', season: 2021, round: 19, name: 'São Paulo Grand Prix', circuit: 'Interlagos', country: 'Brazil', date: '2021-11-14' }),
  race({ raceId: '2021_17', season: 2021, round: 17, name: 'United States Grand Prix', circuit: 'Austin', country: 'United States', date: '2021-10-24' }),
  race({ raceId: '2021_9', season: 2021, round: 9, name: 'Austrian Grand Prix', circuit: 'Spielberg', country: 'Austria', date: '2021-07-04' }),
  race({ raceId: '2020_11', season: 2020, round: 11, name: 'Eifel Grand Prix', circuit: 'Nürburgring', country: 'Germany', date: '2020-10-11', wet: true }),
]
/** 170 generated races, 2018-2025: only ever used here. */
const many = Array.from({ length: 170 }, (_, i) =>
  race({ raceId: `${2018 + (i % 8)}_${1 + Math.floor(i / 8)}`, season: 2018 + (i % 8), round: 1 + Math.floor(i / 8), name: `Race ${i} Grand Prix`, durationS: 9000 - i }))
const ids = (list: RaceIndexEntry[]) => list.map((r) => r.raceId)

describe('searchRaces', () => {
  it('covers race, circuit, country and year', () => {
    for (const q of ['hungarian', 'hungaroring', 'hungary', '2019']) expect(ids(searchRaces(RACES, q))).toEqual(['2019_12'])
  })
  it('ignores case and accents, both ways', () => {
    expect(ids(searchRaces(RACES, 'SAO paulo'))).toEqual(['2021_19'])
    expect(ids(searchRaces(RACES, 'nürburg'))).toEqual(['2020_11'])
  })
  it('needs every word, in any order', () => {
    expect(ids(searchRaces(RACES, '2021 brazil'))).toEqual(['2021_19'])
    expect(searchRaces(RACES, '2019 brazil')).toEqual([])
  })
  it('matches short words at the start only, so "us" is not Austria', () => {
    expect(ids(searchRaces(RACES, 'us'))).toEqual(['2021_17'])
    expect(ids(searchRaces(RACES, 'usa'))).toEqual(['2021_17'])
    expect(ids(searchRaces(RACES, 'ring'))).toEqual(['2019_12', '2020_11'])
  })
  it('returns everything for a blank query', () => expect(searchRaces(RACES, '  ')).toHaveLength(5))
})

describe('groupBySeason', () => {
  it('puts the newest season first and keeps calendar order inside it', () => {
    const g = groupBySeason(RACES)
    expect(g.map((x) => x.season)).toEqual([2021, 2020, 2019])
    expect(ids(g[0].races)).toEqual(['2021_9', '2021_17', '2021_19'])
  })
  it('keeps all 170 and switches to season blocks', () => {
    const g = groupBySeason(many)
    expect(g).toHaveLength(8)
    expect(g.flatMap((x) => x.races)).toHaveLength(170)
    expect(isDense(g)).toBe(true)
    expect(isDense(groupBySeason(RACES))).toBe(false)
  })
})

describe('featuredRace', () => {
  it('takes the shortest with a safety car and no red flag', () => {
    const pick = featuredRace([
      race({ raceId: '2020_1', durationS: 100 }),
      race({ raceId: '2020_2', durationS: 200, safetyCars: 1, redFlags: 1 }),
      race({ raceId: '2020_3', durationS: 400, safetyCars: 1 }),
      race({ raceId: '2020_4', durationS: 300, safetyCars: 2 }),
    ])
    expect(pick?.race.raceId).toBe('2020_4')
    expect(pick?.rule).toMatch(/safety car/)
  })
  it('says so when it falls back to the shortest', () => {
    const pick = featuredRace([race({ raceId: '2020_1', durationS: 100 }), race({ durationS: 200 })])
    expect(pick).toMatchObject({ race: { raceId: '2020_1' }, rule: 'The shortest race here.' })
    expect(featuredRace([])).toBeNull()
  })
})

describe('wording', () => {
  it('writes tags, dates and lengths', () => {
    expect(raceTags({ wet: true, safetyCars: 1, redFlags: 2 }).map((t) => t.label)).toEqual(['Rain', '1 safety car', '2 red flags'])
    expect(formatDate('2019-08-04')).toBe('4 August 2019')
    expect(formatDate('2019-08-04', true)).toBe('4 Aug')
    expect([formatDuration(5700), formatDuration(3600), formatDuration(700), formatDuration(20)]).toEqual(['1 h 35 min', '1 h 00 min', '12 min', '20 s'])
  })
  it('leaves out a missing temperature instead of printing 0', () => {
    const w: WeatherRow = { t: 0, air: null, track: null, rain: false, windMs: null, windDeg: null }
    expect(conditions({ weather: [w] }, false)).toEqual(['Dry'])
    expect(conditions({ weather: [] }, null)).toEqual([])
  })
  it('times a journey at the speed each step plays', () => {
    const step = { driver: 'HAM', view: 'map' as const, caption: '' }
    expect(journeySeconds({ steps: [{ ...step, t: 0, tEnd: 60, speed: 1 }, { ...step, t: 100, tEnd: 200, speed: 5 }] })).toBe(80)
  })
})

describe('gridLayout', () => {
  it('leaves an empty place empty, and separates pit lane from unknown', () => {
    const g = gridLayout([driver('CCC', 4), driver('AAA', 1), driver('PIT', 0), driver('BBB', 2), driver('UNK', null)])
    expect(g.slots.map((d) => d?.code ?? null)).toEqual(['AAA', 'BBB', null, 'CCC'])
    expect([g.pitLane[0].code, g.unknown[0].code]).toEqual(['PIT', 'UNK'])
  })
  it('never drops a driver when two share a place', () => {
    expect(gridLayout([driver('AAA', 1), driver('BBB', 1)]).slots).toHaveLength(2)
  })
  it('defaults to the favourite, then the front of the grid', () => {
    const list = [driver('BBB', 2), driver('AAA', 1)]
    expect(defaultDriver(list, 'BBB')).toBe('BBB')
    expect(defaultDriver(list, 'ZZZ')).toBe('AAA')
  })
})

describe('the start and the seats', () => {
  const start = (title: string) => ({ moments: [{ id: 's', t: 0, tEnd: 5, lap: 1, kind: 'start' as const, title, body: '', drivers: [], importance: 5, origin: 'data' as const }] })
  it('promises the lights only when they were what started the race', () => {
    expect(gridHint(start('Lights out'))).toMatch(/the lights go out\.$/)
    for (const r of [start('The cars leave the pit lane'), start('The race starts'), { moments: [] }]) expect(gridHint(r)).not.toMatch(/lights/i)
  })
  it('never opens in a car that has no data, favourite or not', () => {
    const list = [{ ...driver('AAA', 1), hasTelemetry: false }, driver('BBB', 2)]
    expect(defaultDriver(list, 'AAA')).toBe('BBB')
    expect(defaultDriver(list.slice(0, 1), 'AAA')).toBeNull()
  })
})

describe('links and storage', () => {
  it('builds watch links', () => {
    expect(watchPath('2019_12', { driver: 'HAM' })).toBe('/races/2019_12/watch?driver=HAM')
    expect(watchPath('2019_12', { driver: 'HAM', sync: true })).toBe('/races/2019_12/watch?driver=HAM&sync=1')
    expect(watchPath('2019_12', { journey: 'a b' })).toBe('/races/2019_12/watch?journey=a+b')
  })
  it('treats a malformed rp-last as absent', () => {
    expect(parseLast(JSON.stringify({ raceId: '2019_12', driver: 'HAM', t: 10, lap: 2, savedAt: 1 }))).toMatchObject({ driver: 'HAM', lap: 2 })
    for (const bad of [null, '', '{', 'null', '{"raceId":"x"}', '{"raceId":"x","driver":"<b>","t":1,"lap":1}', '{"raceId":"x","driver":"HAM","t":null,"lap":1}']) expect(parseLast(bad)).toBeNull()
  })
})

describe('smooth', () => {
  it('still passes through every point, and leaves other paths alone', () => {
    const out = smooth('M0 0L50 0L60 10L0 40Z')
    for (const p of ['M0.00 0.00', ' 50.00 0.00', ' 60.00 10.00', ' 0.00 40.00', ' 0.00 0.00Z']) expect(out).toContain(p)
    expect(smooth('M0 0C1 1 2 2 3 3Z')).toBe('M0 0C1 1 2 2 3 3Z')
  })
})
