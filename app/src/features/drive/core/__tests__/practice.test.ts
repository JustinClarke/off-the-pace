import { afterEach, describe, expect, it, vi } from 'vitest'
import { corner, L, ring } from '../../game/__tests__/fakes'
import { LapBook } from '../book'
import { FINISHED, INVALID, REC_HZ, type TimedCar } from '../lap'
import { AttemptTimer, lastCorner, PracticeBook, practiceCorners, type PracticeCorner } from '../practice'
import { attemptBests, clearTrack, loadAttempt, loadBest, loadLast, loadLog, saveAttempt, saveBest, saveLog, type LapLog } from '../store'
import { newPose, poseAt, timeAt } from '../trace'
import { DEFAULT_ASSISTS, STEP, type CoachCorner, type CoachPlan } from '../types'

const mod = (x: number) => ((x % L) + L) % L
const car = (s: number, over: Partial<TimedCar> = {}): TimedCar => ({ s: mod(s), lat: 0, v: 50, throttle: 1, brake: 0, gear: 5, drsOpen: 0, wheels: ['road', 'road', 'road', 'road'], ...over })
const OFF: TimedCar['wheels'] = ['verge', 'verge', 'paving', 'verge']
const spot = (o: Partial<PracticeCorner> = {}): PracticeCorner => ({ id: '1', label: 'Turn 1', start: 1000, length: 500, turnIn: 50, lat: 1, v: 50, ...o })

/** Drives from s0 metres past the start of the stretch. */
function drive(t: AttemptTimer, start: number, secs: number, speed: (t: number) => number, over?: (p: number) => Partial<TimedCar>, p = 0) {
  const events: number[] = []
  for (let i = 0; i < Math.round(secs / STEP); i++) {
    p += speed(i * STEP) * STEP
    events.push(t.step(car(start + p, over?.(p))))
  }
  return { p, count: (e: number) => events.filter((x) => x & e).length }
}
const attempt = (v: number, c = spot()) => {
  const t = new AttemptTimer(L)
  t.start(car(c.start), c.length)
  drive(t, c.start, c.length / v + 0.1, () => v, (p) => ({ lat: Math.sin(p / 50), v }))
  return t.last!
}
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

describe('practice corners', () => {
  const base = ring()
  const turns = (...at: number[]) => at.map((s, i) => ({ number: i + 1, letter: '', s, x: 0, y: 0 }))
  const list = (at: number[], corners: CoachCorner[]) => {
    const flat = (v: number) => new Float32Array(400).fill(v)
    const plan: CoachPlan = { n: 400, step: L / 400, lat: flat(1.5), v: flat(30), brake: flat(0), throttle: flat(1), corners }
    return practiceCorners({ ...base, file: { ...base.file, track: { ...base.file.track, corners: turns(...at) } } }, plan)
  }

  it('leaves out the run to the first corner, and starts and ends round the coach’s marks', () => {
    const [c, ...rest] = list([600], [corner(600)])
    expect(rest).toEqual([])
    expect(c).toEqual({ id: '1', label: 'Turn 1', start: 250, length: 560, turnIn: 570, lat: 1.5, v: 30 })
  })
  it('joined corners run from the first one’s brakes to the last one’s full throttle, told by the coach as one or as two', () => {
    const two = list([500, 600], [corner(500, { label: 'Turn 1' }), corner(600, { label: 'Turn 2' })])
    expect(two).toHaveLength(1)
    expect(two[0]).toMatchObject({ id: '1-2', label: 'Turns 1 and 2', start: 150, length: 660, turnIn: 470 })
    expect(list([500, 600], [corner(500, { label: 'Turns 1 and 2', fullFrom: 660 })])).toEqual(two)
  })
  it('a corner without braking is measured from where the car turns in', () => {
    expect(list([600], [corner(600, { brakeFrom: null })])[0]).toMatchObject({ start: 320, length: 490 })
  })
  it('runs across the start line, before a corner just after it and after one just before it', () => {
    expect(list([100], [corner(100)])[0]).toMatchObject({ start: 950, length: 560 })
    expect(list([1150], [corner(1150, { fullFrom: 10 })])[0]).toMatchObject({ start: 800, length: 560 })
  })
  it('ends at the next braking point when that comes first, but always takes in some of the exit', () => {
    const c = (b: number) => list([300, 700], [corner(300), corner(700, { label: 'Turn 2', brakeFrom: b })])[0].length
    expect(c(450)).toBe(250 + 160 + 90)
    expect(c(370)).toBe(250 + 160 + 50)
  })
  it('is never as long as the lap', () => {
    expect(list([600], [corner(600, { fullFrom: 450 })])[0].length).toBeLessThan(L)
  })
  it('without corner names every stop of the coach’s is one', () => {
    const c = list([], [corner(300, { label: 'Corner 1' }), corner(700, { label: 'Corner 2' })])
    expect(c.map((x) => x.id)).toEqual(['1', '2'])
  })
  it('knows which corner was driven last', () => {
    const c = list([300, 700], [corner(300), corner(700, { label: 'Turn 2' })])
    expect([100, 269, 271, 669, 671, 1199].map((s) => lastCorner(c, s, L)!.id)).toEqual(['2', '2', '1', '1', '2', '2'])
    expect(lastCorner([], 5, L)).toBeNull()
  })
})

describe('attempt timer', () => {
  it('times to the moment the finish is crossed, over the start line, not to a step', () => {
    for (const v of [47.3, 61.7, 83.9]) {
      const r = attempt(v)
      expect(r.timeS).toBeCloseTo(500 / v, 9)
      expect(r.valid).toBe(true)
    }
  })
  it('records a ghost that is where the car was, and a gap that is right, on both sides of the line', () => {
    const { trace, timeS } = attempt(50)
    const p = newPose()
    for (let s = 1; s < 500; s += 23) {
      poseAt(trace!, timeAt(trace!, s), p)
      expect(p.s).toBeCloseTo(s, 1)
      expect(p.lat).toBeCloseTo(Math.sin(s / 50), 1)
      expect(timeAt(trace!, s)).toBeCloseTo(s / 50, 3)
    }
    expect(poseAt(trace!, timeS - 1e-9, p).s).toBeCloseTo(500, 3)
    expect(timeAt(trace!, 500)).toBeCloseTo(timeS, 6)
    expect((trace!.n - 1) / trace!.hz).toBeGreaterThanOrEqual(timeS)
  })
  it('finishes once', () => {
    const t = new AttemptTimer(L)
    t.start(car(1000), 500)
    const r = drive(t, 1000, 60, () => 50)
    expect(r.count(FINISHED)).toBe(1)
    expect(t.running).toBe(false)
  })
  it('going backwards, over the start and the line too, only costs time', () => {
    const t = new AttemptTimer(L)
    t.start(car(1000), 500)
    const a = drive(t, 1000, 6, () => -20)
    expect(t.prog).toBeCloseTo(-120, 6)
    const b = drive(t, 1000, 13, () => 50, undefined, a.p)
    expect(a.count(FINISHED) + b.count(FINISHED)).toBe(1)
    expect(t.last!.timeS).toBeCloseTo(6 + 620 / 50, 6)
    expect(t.last!.valid).toBe(true)
    expect(timeAt(t.last!.trace!, 500)).toBeCloseTo(t.last!.timeS, 6)
  })
  it('a stop costs exactly its length', () => {
    const t = new AttemptTimer(L)
    t.start(car(1000), 500)
    drive(t, 1000, 15, (x) => (x >= 4 && x < 7 ? 0 : 50))
    expect(t.last!.timeS).toBeCloseTo(13, 6)
  })
  it('does not count with all four wheels off, or after being picked up or jumping, and says so once', () => {
    const t = new AttemptTimer(L)
    t.start(car(1000), 500)
    expect(drive(t, 1000, 2, () => 50, () => ({ wheels: ['verge', 'verge', 'verge', 'kerb'] })).count(INVALID)).toBe(0)
    expect(drive(t, 1000, 9, () => 50, () => ({ wheels: OFF }), 100).count(INVALID)).toBe(1)
    expect(t.last).toMatchObject({ valid: false, why: 'off' })
    t.start(car(1000), 500)
    expect(t.valid).toBe(true)
    expect(t.moved(car(1010))).toBe(INVALID)
    expect(t.why).toBe('recover')
    t.start(car(1000), 500)
    expect(t.step(car(1100))).toBe(INVALID)
    expect(t.why).toBe('cut')
  })
  it('an endless attempt still ends, without a recording', () => {
    const t = new AttemptTimer(L)
    t.start(car(1000), 500)
    const a = drive(t, 1000, 181, () => 0)
    drive(t, 1000, 11, () => 50, undefined, a.p)
    expect(t.last).toMatchObject({ valid: true, trace: null })
    expect(new PracticeBook('2000_1', DEFAULT_ASSISTS, L).finish(spot(), t.last!)).toMatchObject({ counted: false, best: false })
  })
})

describe('best attempts', () => {
  const ID = '2000_1'
  const A = DEFAULT_ASSISTS
  const c = spot()
  const key = () => Object.keys(localStorage).find((k) => k.includes('try:'))!

  it('only a quicker one that counts takes over, and it is there next time', () => {
    const b = new PracticeBook(ID, A, L)
    expect(b.finish(c, attempt(50))).toMatchObject({ best: true, first: true, gapS: NaN, counted: true })
    expect(b.finish(c, { ...attempt(60), valid: false, why: 'off' })).toMatchObject({ best: false, counted: false, why: 'off' })
    const slow = b.finish(c, attempt(40))
    expect(slow).toMatchObject({ best: false, first: false })
    expect(slow.gapS).toBeCloseTo(2.5, 6)
    const quick = b.finish(c, attempt(62.5))
    expect(quick).toMatchObject({ best: true, first: false })
    expect(quick.gapS).toBeCloseTo(-2, 6)
    b.save()
    const again = new PracticeBook(ID, A, L).best(c)!
    expect(again.timeS).toBeCloseTo(8, 9)
    expect(again.hz).toBe(REC_HZ)
    expect(timeAt(again, 250)).toBeCloseTo(4, 3)
    expect([...attemptBests(ID, A, [c, spot({ id: '2' })])]).toEqual([['1', again.timeS]])
  })
  it('is kept apart by corner, by aids and by road', () => {
    saveAttempt(ID, A, c, attempt(50).trace!)
    expect(loadAttempt(ID, A, spot({ id: '2' }), L)).toBeNull()
    expect(loadAttempt(ID, { ...A, abs: false }, c, L)).toBeNull()
    expect(loadAttempt('2000_2', A, c, L)).toBeNull()
    saveAttempt('2025_8', A, c, attempt(50).trace!)
    expect(Object.keys(localStorage).some((k) => k.startsWith('otp-drive-v1:try:2025_8~'))).toBe(true)
  })
  it('is ignored once the corner starts, ends or begins at another speed', () => {
    saveAttempt(ID, A, c, attempt(50).trace!)
    expect(loadAttempt(ID, A, spot({ start: 1000.1 }), L)).not.toBeNull()
    for (const o of [{ start: 1003 }, { length: 497 }, { length: 503 }, { v: 52 }]) expect(loadAttempt(ID, A, spot(o), L)).toBeNull()
  })
  it('does not trust what it reads', () => {
    saveAttempt(ID, A, c, attempt(50).trace!)
    const k = key()
    const good = JSON.parse(localStorage.getItem(k)!)
    for (const bad of ['', '{', 'null', '7', '[]', '{}', JSON.stringify({ ...good, s: null }), JSON.stringify({ ...good, lat: good.lat.slice(1) }), JSON.stringify({ ...good, v: good.v.map(() => 'x') }),
      JSON.stringify({ ...good, timeS: -1 }), JSON.stringify({ ...good, timeS: 99 }), JSON.stringify({ ...good, start: undefined })]) {
      localStorage.setItem(k, bad)
      expect(loadAttempt(ID, A, c, L)).toBeNull()
    }
  })
  it('goes with the track’s laps when they are cleared, and leaves other tracks alone', () => {
    saveAttempt(ID, A, c, attempt(50).trace!)
    saveAttempt('2000_11', A, c, attempt(50).trace!)
    clearTrack(ID)
    expect(Object.keys(localStorage)).toEqual([expect.stringContaining('try:2000_11:')])
  })
  it('works for the visit with storage blocked', () => {
    const no = () => { throw new Error('blocked') }
    vi.stubGlobal('localStorage', { getItem: no, setItem: no, removeItem: no, key: no, get length() { return no() } })
    const b = new PracticeBook(ID, A, L)
    b.finish(c, attempt(50))
    expect(() => b.save()).not.toThrow()
    expect(b.best(c)!.timeS).toBeCloseTo(10, 9)
  })
  it('when storage is full practice makes way for laps, and laps never for practice', () => {
    const tr = attempt(50).trace!
    const lap = { ...tr, s: tr.s.map((s) => s * (L / 500)) }
    const log: LapLog = { length: L, n: 1, firstS: 9, fromStart: true, bestS: 9, sectors: [null, null, null], times: [9] }
    const real = localStorage
    const used = () => Object.keys(real).reduce((a, k) => a + k.length + real.getItem(k)!.length, 0)
    let room = Infinity
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => real.getItem(k), removeItem: (k: string) => real.removeItem(k), key: (i: number) => real.key(i), get length() { return real.length },
      setItem(k: string, v: string) {
        if (used() - (real.getItem(k)?.length ?? -k.length) + v.length > room) throw new Error('full')
        real.setItem(k, v)
      },
    })
    const book = new LapBook(ID, A, L)
    book.finish({ timeS: lap.timeS, valid: true, why: null, sectors: null, trace: lap }, null)
    book.save()
    const laps = JSON.stringify(real)
    room = used() + 100
    expect(saveAttempt(ID, A, c, tr)).toBe(false)
    expect(JSON.stringify(real)).toBe(laps)
    expect(laps).toContain('lap:2000_1')
    room = Infinity
    saveAttempt(ID, A, c, tr)
    room = used()
    expect(saveLog('2000_3', A, log)).toBe(true)
    expect(attemptBests(ID, A, [c]).size).toBe(0)
    room = Infinity
    saveAttempt(ID, A, c, tr)
    saveAttempt('2000_3', A, c, tr)
    room = used()
    expect(saveAttempt(ID, A, spot({ id: '2' }), tr)).toBe(true) // the other track's goes first
    expect(attemptBests(ID, A, [c, spot({ id: '2' })]).size).toBe(2)
    expect(saveBest('2000_3', A, lap, null)).toBe(true)
    expect(loadBest(ID, A, L)).not.toBeNull()
    expect(loadLast(ID, A, L)).not.toBeNull()
    expect(loadLog(ID, A, L)).not.toBeNull()
  })
})
