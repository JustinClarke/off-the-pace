import { describe, expect, it } from 'vitest'
import { FINISHED, INVALID, LapTimer, SECTOR, STARTED, type TimedCar } from '../lap'
import { makeTrace, newPose, poseAt, timeAt } from '../trace'
import { STEP } from '../types'

const L = 1000
const mod = (x: number) => ((x % L) + L) % L
const car = (s: number, over: Partial<TimedCar> = {}): TimedCar => ({
  s: mod(s), lat: 0, v: 50, throttle: 1, brake: 0, gear: 5, drsOpen: 0, wheels: ['road', 'road', 'road', 'road'], ...over,
})
const OFF: TimedCar['wheels'] = ['verge', 'verge', 'verge', 'verge']

/** Drive at speed(t) from s0 for `secs`; returns every event with the time it was reported. */
function drive(t: LapTimer, from: number, secs: number, speed: (t: number) => number, over?: (p: number) => Partial<TimedCar>) {
  let p = from
  const events: number[] = []
  const n = Math.round(secs / STEP)
  for (let i = 0; i < n; i++) {
    p += speed(i * STEP) * STEP
    events.push(t.step(car(p, over?.(p))))
  }
  return { p, events, all: events.reduce((a, b) => a | b, 0), count: (e: number) => events.filter((x) => x & e).length }
}

describe('lap timing', () => {
  it('times a lap to the moment the line is crossed, not to a step', () => {
    for (const v of [47.3, 61.7, 83.9]) {
      const t = new LapTimer(L, null)
      t.reset(L - 100.123)
      const r = drive(t, -100.123, (2 * L + 130) / v, () => v)
      expect(r.count(FINISHED)).toBe(2)
      expect(t.last!.timeS).toBeCloseTo(L / v, 9)
      expect(t.last!.valid).toBe(true)
    }
  })

  it('stays within a tenth of a millisecond when braking hard across the line', () => {
    const t = new LapTimer(L, null)
    t.reset(L - 50)
    // 90 m/s to the line, then -45 m/s2 somewhere in the lap and back to 60.
    let p = -50
    let v = 90
    let time = 0
    let started = 0
    let exact = 0
    while (!t.last) {
      const a = p > 960 ? -45 : 0
      const v1 = v + a * STEP
      const p1 = p + ((v + v1) / 2) * STEP
      if (p < 0 && p1 >= 0) started = time + -p / v
      if (p < L && p1 >= L) exact = time + (a ? (-v + Math.sqrt(v * v + 2 * a * (L - p))) / a : (L - p) / v)
      p = p1
      v = v1
      time += STEP
      t.step(car(p))
    }
    expect(Math.abs(t.last.timeS - (exact - started))).toBeLessThan(1e-4)
  })

  it('sectors add up to the lap and are reported once each', () => {
    const t = new LapTimer(L, [300, 800])
    t.reset(L - 100)
    const r = drive(t, -100, (L + 110) / 50, () => 50)
    expect(r.count(SECTOR)).toBe(2)
    const [a, b, c] = t.last!.sectors!
    expect(a).toBeCloseTo(6, 6)
    expect(b).toBeCloseTo(10, 6)
    expect(a + b + c).toBeCloseTo(t.last!.timeS, 9)
  })

  it('does not count reversing over the line and crossing it again', () => {
    const t = new LapTimer(L, null)
    t.reset(L - 20)
    // Forwards over the line, back over it, forwards again, three times.
    const r = drive(t, -20, 24, (s) => (Math.floor(s / 4) % 2 ? -20 : 20))
    expect(r.count(FINISHED)).toBe(0)
    expect(r.count(STARTED)).toBe(1)
    expect(t.last).toBeNull()
  })

  it('does not count a lap driven backwards', () => {
    const t = new LapTimer(L, null)
    t.reset(L - 20)
    drive(t, -20, 1, () => 40)
    const r = drive(t, 20, 60, () => -50)
    expect(r.count(FINISHED)).toBe(0)
  })

  it('a jump to another part of the lap, as at a crossover, spoils it', () => {
    const t = new LapTimer(L, null)
    t.reset(L - 20)
    drive(t, -20, 4, () => 50)
    expect(t.valid).toBe(true)
    expect(t.step(car(600)) & INVALID).toBeTruthy()
    expect(t.why).toBe('cut')
    drive(t, 600, 9, () => 50)
    expect(t.last!.valid).toBe(false)
    // A jump back over the line cannot finish a lap either, but the next pass starts a clean one.
    const u = new LapTimer(L, null)
    u.reset(L - 20)
    drive(u, -20, 2, () => 50)
    u.step(car(900))
    const r = drive(u, 900, 4, () => 50)
    expect(r.count(FINISHED)).toBe(0)
    expect(r.count(STARTED)).toBe(1)
    expect(u.valid).toBe(true)
  })

  it('a lap stops counting only when all four wheels are past the kerbs, and says so once', () => {
    const t = new LapTimer(L, null)
    t.reset(L - 20)
    const three = drive(t, -20, 3, () => 50, () => ({ wheels: ['verge', 'verge', 'verge', 'kerb'] }))
    expect(three.all & INVALID).toBe(0)
    const four = drive(t, 130, 3, () => 50, () => ({ wheels: OFF }))
    expect(four.count(INVALID)).toBe(1)
    expect(t.why).toBe('off')
    drive(t, 280, 15, () => 50)
    expect(t.last!.valid).toBe(false)
    expect(t.valid).toBe(true) // the next lap starts clean
  })

  it('going off on the way to the line costs nothing', () => {
    const t = new LapTimer(L, null)
    t.reset(L - 200)
    drive(t, -200, 3, () => 50, () => ({ wheels: OFF }))
    drive(t, -50, 2, () => 50)
    expect(t.running && t.valid).toBe(true)
  })

  it('being put back on the road spoils the lap but not the next one', () => {
    const t = new LapTimer(L, null)
    t.reset(L - 20)
    drive(t, -20, 4, () => 50)
    t.moved(175)
    expect(t.why).toBe('recover')
    drive(t, 175, 17, () => 50)
    expect(t.last!.valid).toBe(false)
    expect(t.valid).toBe(true)
  })

  it('restart in the middle of a lap gives a clean run to the line', () => {
    const t = new LapTimer(L, null)
    t.reset(L - 20)
    drive(t, -20, 9, () => 50)
    t.reset(L - 100)
    expect(t.running).toBe(false)
    expect(t.lapTime).toBe(0)
    drive(t, -100, 23, () => 50)
    expect(t.last!.timeS).toBeCloseTo(20, 9)
  })
})

describe('recorded lap', () => {
  const speed = (s: number) => 50 + 15 * Math.sin(s / 2)
  const t = new LapTimer(L, null)
  t.reset(L - 100)
  drive(t, -100, 40, speed, (p) => ({ lat: Math.sin(p / 100) }))
  const tr = t.last!.trace!

  it('starts at the line, ends at the line, and never goes back', () => {
    expect(tr.s[0]).toBe(0)
    expect((tr.n - 1) / tr.hz).toBeGreaterThanOrEqual(tr.timeS)
    expect(timeAt(tr, L)).toBeCloseTo(tr.timeS, 6)
    for (let i = 1; i < tr.n; i++) expect(tr.s[i]).toBeGreaterThan(tr.s[i - 1])
  })

  it('gives back the same place it was recorded at', () => {
    const p = newPose()
    for (let s = 5; s < L; s += 37) {
      poseAt(tr, timeAt(tr, s), p)
      expect(Math.abs(p.s - s)).toBeLessThan(0.05)
      expect(Math.abs(p.lat - Math.sin(s / 100))).toBeLessThan(0.02)
    }
  })

  it('delta is taken at the same place: a slower lap loses steadily, and a stop costs exactly its length', () => {
    const even = new LapTimer(L, null)
    even.reset(L - 100)
    drive(even, -100, 23, () => 50)
    const rival = even.last!.trace!
    const u = new LapTimer(L, null)
    u.reset(L - 100)
    let p = -100
    for (let i = 0; i < 10 / STEP; i++) {
      p += 40 * STEP
      u.step(car(p))
      if (u.running && u.prog > 1) expect(u.lapTime - timeAt(rival, u.prog)).toBeCloseTo(u.prog / 40 - u.prog / 50, 6)
    }
    const before = u.lapTime - timeAt(rival, u.prog)
    for (let i = 0; i < 2 / STEP; i++) u.step(car(p))
    expect(u.lapTime - timeAt(rival, u.prog) - before).toBeCloseTo(2, 6)
  })

  it('a rival who has finished carries on into the next lap', () => {
    const g = makeTrace({ hz: 4, timeS: 20, s: Array.from({ length: 82 }, (_, i) => i * 12.5), lat: Array(82).fill(1), v: Array(82).fill(50), throttle: Array(82).fill(1), brake: Array(82).fill(0), gear: Array(82).fill(5), drs: Array(82).fill(0) }, L)
    const p = newPose()
    expect(poseAt(g, 19.999, p).s).toBeCloseTo(999.95, 3)
    expect(poseAt(g, 20.1, p).s).toBeCloseTo(5, 3)
    expect(poseAt(g, -1, p).s).toBe(0)
  })
})
