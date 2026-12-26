import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildTrack } from '../../../replay/onboard/track'
import { ring, steady, L } from '../../game/__tests__/fakes'
import { runUp } from '../../game/session'
import { fairDriver, improvement, momentOf, type Done } from '../../game/words'
import { LapBook } from '../book'
import type { LapResult } from '../lap'
import { loadReference, makeReference } from '../reference'
import { clearTrack, loadChase, loadLast, loadLog, saveBest, saveChase, trackBests } from '../store'
import { DEFAULT_ASSISTS as AIDS, type DriveTrackFile, type GhostFile, type GhostInfo } from '../types'

const ID = '2000_1'
const P = 'otp-drive-v1:'
const book = () => new LapBook(ID, AIDS, L)
const lap = (timeS: number, sectors: [number, number, number] = [timeS / 3, timeS / 3, timeS / 3], valid = true): LapResult => ({ timeS, valid, why: valid ? null : 'off', sectors, trace: steady(L / timeS) })
function drive(b: LapBook, r: LapResult) {
  b.lapStart()
  if (r.valid) r.sectors!.forEach((t, i) => b.sector(i, t))
  return b.finish(r, b.best?.trace ?? null)
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear() })

describe('lap book', () => {
  it('remembers best, last, sectors and progress between visits', () => {
    const b = book()
    drive(b, lap(30))
    drive(b, lap(25, [8, 8, 9]))
    drive(b, lap(26, [7, 9, 10]))
    b.save()
    const c = book()
    expect(c.bestS).toBe(25)
    expect(c.best!.trace.timeS).toBe(25)
    expect(c.last!.trace.timeS).toBe(26)
    expect(c.log.sectors).toEqual([7, 8, 9])
    expect(c.ideal).toBe(24)
    expect(c.gained).toBe(5)
    expect(c.log.times).toEqual([30, 25, 26])
    expect(trackBests().get(ID)).toBe(25)
  })

  it('starts from a best lap saved before there was anything else', () => {
    saveBest(ID, AIDS, steady(40), [9, 10, 11])
    expect(localStorage.length).toBe(1)
    const b = book()
    expect(b.bestS).toBe(30)
    expect(b.last!.trace.timeS).toBe(30)
    expect(b.log).toMatchObject({ n: 1, fromStart: false, sectors: [9, 10, 11], times: [30] })
    expect(trackBests().get(ID)).toBe(30)
    expect(drive(b, lap(28))).toMatchObject({ verdict: 'best', first: false })
  })

  it('a lap that did not count changes nothing', () => {
    const b = book()
    drive(b, lap(30))
    const o = drive(b, lap(20, undefined, false))
    expect(o.verdict).toBeNull()
    expect([b.bestS, b.last!.trace.timeS, b.log.n]).toEqual([30, 30, 1])
  })

  it('survives rubbish in every key, field by field', () => {
    const bad = ['{nope', 'null', '5', '"x"', '[]', '{}', '{"length":1200}', '{"length":1200,"times":["a",null,-3],"firstS":1,"bestS":1}', '{"hz":20,"timeS":30,"s":[1,2,3]}',
      JSON.stringify({ hz: 20, timeS: 30, s: Array(9).fill(null), lat: Array(9).fill(0), v: Array(9).fill(0), throttle: Array(9).fill(0), brake: Array(9).fill(0), gear: Array(9).fill(0), drs: Array(9).fill(0) })]
    for (const raw of bad) {
      for (const k of ['lap', 'last', 'log']) localStorage.setItem(`${P}${k}:${ID}:tc-high,abs,stability,auto`, raw)
      localStorage.setItem(`${P}chase`, raw)
      const b = book()
      expect([b.bestS, b.best, b.last, b.ideal]).toEqual([null, null, null, null])
      expect(loadChase()).toEqual({ mode: 'best', driver: null })
      expect(trackBests().size).toBe(0)
      expect(drive(b, lap(30)).first).toBe(true)
    }
    localStorage.setItem(`${P}log:${ID}:tc-high,abs,stability,auto`, JSON.stringify({ length: L, n: 'x', firstS: 31, bestS: 29, sectors: [9, 'x', -1], times: [31, 'a', 30] }))
    expect(loadLog(ID, AIDS, L)).toMatchObject({ n: 2, sectors: [9, null, null], times: [31, 30], bestS: 29 })
  })

  it('plays on with storage blocked, and drops other tracks’ last laps when it is full', () => {
    const no = () => { throw new Error('blocked') }
    vi.stubGlobal('localStorage', { getItem: no, setItem: no, removeItem: no, key: no, get length() { return no() } })
    const b = book()
    drive(b, lap(30))
    b.save()
    clearTrack(ID)
    expect(b.best!.trace.timeS).toBe(30)
    expect(trackBests().size).toBe(0)
    vi.unstubAllGlobals()

    const old = new LapBook('2001_1', AIDS, L)
    drive(old, lap(30))
    old.save()
    const real = localStorage
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => real.getItem(k), removeItem: (k: string) => real.removeItem(k), key: (i: number) => real.key(i), get length() { return real.length },
      setItem: (k: string, v: string) => { if (real.getItem(`${P}last:2001_1:tc-high,abs,stability,auto`)) throw new Error('full'); real.setItem(k, v) },
    })
    const c = book()
    drive(c, lap(30))
    c.save()
    expect(book().best!.trace.timeS).toBe(30)
    expect(loadLast('2001_1', AIDS, L)).toBeNull()
    expect(new LapBook('2001_1', AIDS, L).bestS).toBe(30)
  })

  it('clears one track with all its aids and leaves the others', () => {
    for (const [id, a] of [[ID, AIDS], [ID, { ...AIDS, abs: false }], ['2000_10', AIDS]] as const) {
      const b = new LapBook(id, a, L)
      drive(b, lap(30))
      b.save()
    }
    clearTrack(ID)
    expect([...trackBests().keys()]).toEqual(['2000_10'])
  })

  it('remembers who to chase', () => {
    expect(loadChase().mode).toBe('best')
    saveChase({ mode: 'driver', driver: 'VER' })
    expect(loadChase()).toEqual({ mode: 'driver', driver: 'VER' })
  })
})

describe('words', () => {
  const done = (b: LapBook, r: LapResult): Done => ({ n: 2, result: r, outcome: drive(b, r), review: [], notes: [], who: 'your best' })
  it('leads a slower lap with what improved, and says nothing nice when nothing did', () => {
    const b = book()
    drive(b, lap(30))
    const up = done(b, lap(31, [9, 11, 11]))
    expect(improvement(up)!.text).toBe('Your best sector 1 yet, by 1.00\u00a0s.')
    expect(momentOf(up)).toMatchObject({ kind: 'good', head: 'Best sector 1 yet' })
    const none = done(b, lap(33, [11, 11, 11]))
    expect(improvement(none)).toBeNull()
    expect(momentOf(none)).toMatchObject({ kind: 'plain', head: 'Lap 2' })
    expect(improvement(done(b, lap(32, [10, 11, 11])))!.text).toBe('1.00\u00a0s quicker than the lap before.')
  })
  it('offers a driver within reach', () => {
    const g = [80, 81, 82].map((timeS, i) => ({ driver: `D${i}`, timeS })) as GhostInfo[]
    expect([null, 83, 81.5, 79].map((t) => fairDriver(g, t))).toEqual(['D2', 'D2', 'D1', 'D0'])
  })
})

describe('where laps start', () => {
  it('has a start even when the reference lap cannot be fetched or never answers', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = ring()
    t.file.ghosts = [{ driver: 'VER' } as GhostInfo]
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    const a = await loadReference(t)
    vi.stubGlobal('fetch', (_: string, o: RequestInit) => new Promise((_ok, no) => o.signal!.addEventListener('abort', () => no(new Error('aborted')))))
    const b = await loadReference(t, 0.02)
    expect(a.v(1100)).toBeGreaterThan(12)
    expect(b.v(1100)).toBe(a.v(1100))
    expect(a.lat(1100)).toBe(0)
  })

  const DATA = resolve(__dirname, '../../../../../public/data/drive')
  it.skipIf(!existsSync(`${DATA}/index.json`))('is never much too fast, on any track, without the reference lap', () => {
    const off: string[] = []
    for (const id of readdirSync(DATA).filter((d) => /^\d{4}_\d+$/.test(d))) {
      const file = JSON.parse(readFileSync(`${DATA}/${id}/track.json`, 'utf8')) as DriveTrackFile
      const t = { file, model: buildTrack(file.track, file.widths) }
      const g = JSON.parse(readFileSync(`${DATA}/${id}/ghost/${file.ghosts[0].driver}.json`, 'utf8')) as GhostFile
      const s = t.model.length - runUp(t)
      const d = (makeReference(t, null).v(s) - makeReference(t, g).v(s)) * 3.6
      if (d > 35 || d < -65) off.push(`${id} ${d.toFixed(0)} of ${(makeReference(t, g).v(s) * 3.6).toFixed(0)}`)
    }
    expect(off).toEqual([])
  })
})
