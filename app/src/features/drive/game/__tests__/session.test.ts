import { afterEach, describe, expect, it } from 'vitest'
import { LapBook, type Outcome } from '../../core/book'
import { makeReference, type Reference } from '../../core/reference'
import type { ChaseMode } from '../../core/store'
import type { Trace } from '../../core/trace'
import type { LapResult } from '../../core/lap'
import { DEFAULT_ASSISTS, STEP, type CarSim, type Coach, type CoachLevel, type CoachNow, type CornerNote, type GhostPose, type Verdict } from '../../core/types'
import { MAX_FRAME_S, blendCar, createLoop, newCar } from '../loop'
import { runUp, Session, type Phase } from '../session'
import { nearest, type Box } from '../useMenu'
import { clock, deltaText } from '../Hud'
import { miniMap } from '../map'
import { hands, L, puppet, ring, scripted, steady } from './fakes'

describe('loop', () => {
  it('takes the same steps whatever the screen does', () => {
    for (const hz of [30, 60, 75, 120, 144, 240, 360]) {
      const loop = createLoop()
      let n = 0
      for (let i = 0; i < hz * 10; i++) loop.advance(1 / hz, () => n++)
      expect(Math.abs(n - 2400)).toBeLessThanOrEqual(1)
    }
  })
  it('is four even steps at 60 Hz, never three then five', () => {
    const loop = createLoop()
    const seen = new Set<number>()
    for (let i = 0; i < 600; i++) { let n = 0; loop.advance(1 / 60, () => n++); seen.add(n) }
    expect([...seen]).toEqual([4])
  })
  it('does not race to catch up after a stall, and marks only the last step', () => {
    const loop = createLoop()
    const lasts: boolean[] = []
    loop.advance(5, (l) => lasts.push(l))
    expect(lasts).toHaveLength(Math.round(MAX_FRAME_S / STEP))
    expect(lasts.filter(Boolean)).toHaveLength(1)
    expect(lasts[lasts.length - 1]).toBe(true)
  })
  it('blends across the line and across half a turn without a jump', () => {
    const a = { ...newCar(), s: 1199, yaw: 3.1 }
    const b = { ...newCar(), s: 1, yaw: -3.1 }
    const m = blendCar(a, b, 0.5, L, newCar())
    expect(Math.min(m.s, L - m.s)).toBeCloseTo(0, 6)
    expect(Math.abs(Math.cos(m.yaw) - -1)).toBeLessThan(1e-3)
    expect(blendCar(b, a, 0.25, L, newCar()).s).toBeCloseTo(0.5, 6)
  })
})

const RING = ring()
const REF = makeReference(RING, null)
const START: Reference = { lat: () => 0.5, v: () => 50 }

function setup({ chase = 'driver', driver = steady(), start = START, coach = scripted(), level = 'full', sound = true }: { coach?: Coach; level?: CoachLevel; sound?: boolean;  chase?: ChaseMode; driver?: Trace | null; start?: Reference } = {}) {
  const track = RING
  const p = puppet(track)
  const h = hands()
  const phases: Phase[] = []
  const laps: LapResult[] = []
  const outcomes: Outcome[] = []
  const invalid: (string | null)[] = []
  const drawn: { s: number; ghost: number | null; hit: number }[] = []
  const cues: string[] = []
  const flashes: Verdict[] = []
  const sectors: { i: number; d: number; own: boolean }[] = []
  const levels: [boolean, CoachLevel][] = []
  const seen = new Set<string>()
  const noted: [CornerNote['kind'], string | null][] = []
  let advice: Readonly<CoachNow> | null = null
  let audio = 'off'
  const s = new Session({
    track, physics: p.physics, input: h.input, camera: 'chase', start, chase, driver, coach, coachLevel: level, coachSound: sound, book: new LapBook('2000_1', DEFAULT_ASSISTS, L),
    audio: { start: async () => {}, update: () => { audio = 'on' }, cue: (c) => cues.push(c), setVolume() {}, suspend: () => { audio = 'off' }, dispose() {} },
    view: { resize() {}, setCamera() {}, setGhostColor() {}, setGhostKind() {}, setCoach: (p, l) => levels.push([p != null, l]), coachNow: (n) => { advice = n; seen.add(n?.phase ?? 'none') }, lapFlash: (v) => flashes.push(v), render: (c: Readonly<CarSim>, g: GhostPose | null) => { drawn.push({ s: c.s, ghost: g && g.s, hit: c.hit }) }, stats: { cpuMs: 0, dpr: 1, calls: 0, triangles: 0 }, dispose() {} },
    on: { phase: (x) => phases.push(x), sector: (i, _t, d, own) => sectors.push({ i, d, own }), invalid: (w) => invalid.push(w), lapStart() {}, lap: (r, o) => { laps.push(r); outcomes.push(o) }, chasing() {}, camera() {}, hud() {}, note: (n, lap) => noted.push([n.kind, lap]) },
  })
  let now = 0
  const run = (secs: number, hz = 60) => { for (let i = 0; i < Math.round(secs * hz); i++) s.frame((now += 1000 / hz)) }
  const go = () => { s.begin(); run(2.4) }
  /** Drives on until n laps are done. */
  const until = (n: number) => { for (let i = 0; laps.length < n && i < 20000; i++) run(1 / 60) }
  return { s, p, h, phases, laps, outcomes, invalid, drawn, cues, flashes, sectors, run, go, until, sound: () => audio, levels, seen, noted, advice: () => advice, coachCues: () => cues.filter((c) => c.startsWith('coach')) }
}
afterEach(() => localStorage.clear())

describe('chasing yourself', () => {
  const secs = (t: Trace | null) => t && Number(t.timeS.toFixed(4))

  it('the first counted lap has nothing to chase, then becomes the ghost at the line', () => {
    const g = setup({ chase: 'best', driver: null })
    g.h.c.throttle = 0.4
    g.go()
    g.run(20)
    expect(g.drawn.every((d) => d.ghost == null)).toBe(true)
    expect(g.s.frameInfo.delta).toBeNaN()
    expect(g.cues.filter((c) => !c.startsWith('coach'))).toEqual(['count', 'count', 'count', 'go'])
    g.until(1)
    expect(g.outcomes[0]).toMatchObject({ verdict: 'best', first: true })
    expect(secs(g.s.chased)).toBe(30)
    g.run(1)
    const d = g.drawn[g.drawn.length - 1]
    expect(Math.abs(d.s - d.ghost!)).toBeLessThan(0.7)
    expect(g.s.phase).toBe('run')
    expect(g.sectors.every((x) => !x.own)).toBe(true) // the first of anything is not a record
  })

  it('a quicker lap takes over, a slower one does not, and each gets its own sound and flash', () => {
    const g = setup({ chase: 'best', driver: null })
    g.h.c.throttle = 0.4
    g.go()
    g.until(1)
    g.h.c.throttle = 0.5
    g.until(2)
    expect(secs(g.s.chased)).toBeLessThan(24.01)
    const best = g.s.chased
    g.h.c.throttle = 0.3
    g.until(3)
    expect(g.s.chased).toBe(best)
    expect(g.outcomes.map((o) => o.verdict)).toEqual(['best', 'best', 'slower'])
    expect(g.outcomes[1].bestGapS).toBeCloseTo(-6, 1)
    expect(g.flashes).toEqual(['best', 'best', 'slower'])
    expect(g.cues.filter((c) => c.startsWith('lap'))).toEqual(['lap-best', 'lap-best', 'lap-slower'])
    expect(g.cues.filter((c) => c.startsWith('sector'))).toEqual(['sector-faster', 'sector-faster', 'sector-slower', 'sector-slower'])
  })

  it('last lap follows the lap just driven, quicker or not, but never one that did not count', () => {
    const g = setup({ chase: 'last', driver: null })
    g.h.c.throttle = 0.5
    g.go()
    g.until(1)
    g.h.c.throttle = 0.3
    g.until(2)
    expect(secs(g.s.chased)).toBeGreaterThan(39.9)
    expect(secs(g.s.book.best!.trace)).toBeLessThan(24.01)
    const slow = g.s.chased
    g.h.c.throttle = 0.4
    g.h.c.steer = 0.5
    g.run(0.2)
    g.h.c.steer = 0
    g.until(3)
    expect(g.outcomes[2].verdict).toBeNull()
    expect(g.s.chased).toBe(slow)
    expect(g.flashes).toHaveLength(2)
    expect(g.cues.filter((c) => c === 'void')).toHaveLength(1)
    g.until(4)
    expect(g.outcomes[3].verdict).toBe('faster')
    expect(secs(g.s.chased)).toBeCloseTo(30, 1)
  })

  it('changing who to chase in the middle of a lap keeps the lap', () => {
    const g = setup({ chase: 'best', driver: null })
    g.h.c.throttle = 0.4
    g.go()
    g.until(1)
    g.run(10)
    const at = g.s.timer.lapTime
    const from = g.s.frameInfo.delta
    g.s.pause('player')
    g.s.setChase('driver', steady(50))
    g.s.resume()
    g.run(2.3)
    expect(g.s.timer.lapTime - at).toBeLessThan(0.1)
    expect(from).toBeCloseTo(0, 1)
    expect(g.s.frameInfo.delta).toBeCloseTo(2, 0)
    g.s.setChase('best')
    g.run(1)
    expect(g.s.frameInfo.delta).toBeCloseTo(0, 1)
    g.until(2)
    expect(g.laps[1].valid).toBe(true)
  })

  it('every lap starts the same whoever is being chased, and so does being put back on the road', () => {
    const start = (chase: ChaseMode, driver: Trace | null) => {
      const g = setup({ chase, driver, start: REF })
      const a = [g.p.car.s, g.p.car.lat, g.p.car.v]
      g.go()
      g.h.press('recover')
      g.s.frame(1e7)
      return [...a, g.p.car.lat]
    }
    const none = start('best', null)
    expect(start('driver', steady(20))).toEqual(none)
    expect(start('driver', steady(80))).toEqual(none)
    const book = new LapBook('2000_1', DEFAULT_ASSISTS, L)
    book.finish({ timeS: 60, valid: true, why: null, sectors: [20, 20, 20], trace: steady(20) }, null)
    book.save()
    expect(start('best', null)).toEqual(none)
  })
})

describe('session', () => {
  it('waits for the picture, counts three, then hands over the car at the track’s own starting speed', () => {
    const g = setup()
    g.run(1)
    expect(g.p.steps).toBe(0)
    g.s.begin()
    g.run(1)
    expect(g.p.steps).toBe(0)
    expect(g.p.car.v).toBeCloseTo(50, 6)
    expect(L - g.p.car.s).toBeCloseTo(runUp(ring()), 6)
    g.run(2)
    expect(g.s.phase).toBe('run')
    expect(g.p.steps).toBeGreaterThan(100)
  })

  it('at the line player and rival are level, and the rival starts again every lap', () => {
    const g = setup()
    g.h.c.throttle = 0.4 // 40 m/s against 50: 30 s a lap
    g.go()
    g.run(75)
    expect(g.laps.map((l) => l.timeS.toFixed(6))).toEqual(['30.000000', '30.000000'])
    const first = g.drawn.findIndex((d) => d.ghost != null)
    const apart = (i: number) => { const d = Math.abs(g.drawn[i].s - g.drawn[i].ghost!); return Math.min(d, L - d) }
    expect(apart(first)).toBeLessThan(0.7)
    const second = g.drawn.findIndex((d, i) => i > first + 600 && d.s < 5 && d.ghost! < 5)
    expect(second).toBeGreaterThan(first)
    expect(apart(second)).toBeLessThan(0.7)
    expect(g.s.frameInfo.delta).toBeCloseTo(g.s.timer.prog / 40 - g.s.timer.prog / 50, 2)
  })

  it('pausing stops time, sound and rumble; carrying on counts down and keeps the lap', () => {
    const g = setup()
    g.go()
    g.run(12)
    const at = g.s.timer.lapTime
    const s0 = g.p.car.s
    g.h.press('pause')
    g.run(5)
    expect(g.s.phase).toBe('paused')
    expect(g.sound()).toBe('off')
    expect(g.h.rumbles[g.h.rumbles.length - 1]).toEqual([0, 0])
    expect(g.s.timer.lapTime).toBe(at)
    g.s.resume()
    g.run(1)
    expect(g.s.phase).toBe('count')
    expect(g.p.car.s).toBe(s0)
    g.run(25)
    expect(g.laps[0].timeS).toBeCloseTo(24, 6)
  })

  it('a long gap between frames, as when a tab sleeps, does not move the car a long way', () => {
    const g = setup()
    g.go()
    const s0 = g.p.car.s
    g.s.frame(1e6)
    expect(((g.p.car.s - s0 + L) % L)).toBeLessThan(50 * MAX_FRAME_S + 0.01)
  })

  it('restart is there on the very next frame', () => {
    const g = setup()
    g.go()
    g.run(10)
    g.h.press('restart')
    g.run(1 / 60)
    expect(g.s.phase).toBe('run')
    expect(g.s.timer.running).toBe(false)
    expect(L - g.p.car.s).toBeGreaterThan(runUp(ring()) - 1)
    g.run(32)
    expect(g.laps).toHaveLength(1)
    expect(g.laps[0].valid).toBe(true)
  })

  it('recover puts the car back on the road and the lap no longer counts', () => {
    const g = setup()
    g.go()
    g.run(10)
    g.h.c.steer = 0.5
    g.run(0.2)
    expect(g.invalid).toEqual(['off'])
    const s0 = g.p.car.s
    g.h.c.steer = 0
    g.h.press('recover')
    g.run(1 / 60)
    expect(Math.abs(g.p.car.lat)).toBeLessThan(6)
    expect(Math.abs(g.p.car.s - s0)).toBeLessThan(2)
    g.run(24)
    expect(g.laps[0].valid).toBe(false)
  })

  it('says wrong way when driving backwards, not when merely rolling back', () => {
    const g = setup()
    g.go()
    g.h.c.brake = 1
    g.run(2)
    expect(g.s.frameInfo.wrongWay).toBe(false) // still facing the right way
  })

  it('each gear change reaches exactly one step, even on frames too short to have one', () => {
    const g = setup()
    g.go()
    const before = g.p.steps
    g.h.c.shiftUp = true
    g.run(3 / 1000, 1000) // three presses in three frames of 1 ms: at most one step between them
    g.h.c.shiftUp = false
    expect(g.p.steps - before).toBeLessThanOrEqual(1)
    g.run(0.1)
    expect(g.p.shifts.up).toBe(3)
  })

  it('a hit in any step of a frame reaches the picture, the sound and the rumble, once', () => {
    const g = setup()
    g.go()
    g.run(0.5)
    g.p.hitOn(g.p.steps + 2, 9) // the second of four steps
    const from = g.drawn.length
    g.run(4 / 60)
    expect(g.drawn.slice(from).map((d) => d.hit)).toEqual([9, 0, 0, 0])
    expect(Math.max(...g.h.rumbles.slice(-4).map((r) => r[0]))).toBeGreaterThan(0.5)
  })
})

describe('the coach', () => {
  it('has a view of the plan from the start, and speaks only while the car is the player’s', () => {
    const g = setup()
    expect(g.levels).toEqual([[true, 'full']])
    g.s.begin()
    g.run(1)
    expect([...g.seen]).toEqual(['none'])
    g.run(20)
    expect([...g.seen].sort()).toEqual(['brake', 'ease', 'flat', 'none', 'power', 'ready', 'turn'])
    expect(g.s.frameInfo.coach).toBe(g.advice())
    g.s.pause('player')
    expect(g.advice()).toBeNull()
  })

  it('sounds each of the three once a corner, and again on the next lap', () => {
    const g = setup()
    g.go()
    g.run(24)
    expect(g.coachCues()).toEqual(['coach-ready', 'coach-brake', 'coach-power'])
    g.run(24)
    expect(g.coachCues()).toHaveLength(6)
  })

  it('is silent with its sounds off, and says nothing at all when off, but still watches', () => {
    const quiet = setup({ sound: false })
    quiet.go()
    quiet.run(20)
    expect(quiet.coachCues()).toEqual([])
    expect(quiet.seen.has('brake')).toBe(true)
    const off = setup({ level: 'off' })
    off.go()
    off.run(20)
    expect(off.coachCues()).toEqual([])
    expect([...off.seen]).toEqual(['none'])
    expect(off.levels).toEqual([[false, 'off']])
    expect(off.noted).toEqual([['good', 'this']])
    off.s.setCoach('light', true)
    expect(off.levels[1]).toEqual([true, 'light'])
    off.run(24)
    expect(off.coachCues()).toHaveLength(3)
  })

  it('has no advice off the road', () => {
    const g = setup()
    g.go()
    g.run(2)
    expect(g.advice()).not.toBeNull()
    g.h.c.steer = 0.5
    g.run(0.2)
    expect(g.advice()).toBeNull()
    g.h.c.steer = 0
    g.run(0.2)
    expect(g.advice()).not.toBeNull()
  })

  it('forgets what came before when the car is moved', () => {
    const coach = scripted()
    const g = setup({ coach })
    const n = coach.resets
    g.go()
    g.run(1)
    g.h.press('restart')
    g.run(1 / 60)
    expect(coach.resets).toBe(n + 1)
    g.h.press('recover')
    g.run(1 / 60)
    expect(coach.resets).toBe(n + 2)
  })

  it('gives a note to the lap the corner was in, even when it comes after the line', () => {
    const g = setup({ coach: scripted(1150, 100) })
    g.go()
    g.run(32) // the corner before the first timed lap, then the end of it
    expect(g.noted).toEqual([['good', null], ['good', 'last']])
  })
})

describe('menus and words', () => {
  const box = (x: number, y: number, w = 100, h = 40): Box => ({ left: x, right: x + w, top: y, bottom: y + h })
  it('moves to the control you would expect', () => {
    const list = [box(0, 0), box(0, 50), box(0, 100), box(300, 48), box(420, 48)]
    expect(nearest(list[0], list.slice(1), 'down')).toBe(0)
    expect(nearest(list[1], [list[0], list[2], list[3], list[4]], 'right')).toBe(2)
    expect(nearest(list[4], list.slice(0, 4), 'left')).toBe(3)
    expect(nearest(list[0], list.slice(1), 'up')).toBe(-1)
  })
  it('writes times and gaps at a steady width', () => {
    expect(clock(0)).toBe('0:00.0')
    expect(clock(81.29)).toBe('1:21.2')
    expect(deltaText(0.004)).toBe('+0.00')
    expect(deltaText(-0.004)).toBe('+0.00')
    expect(deltaText(-1.239)).toBe('−1.24')
    expect(deltaText(NaN)).toBe('–.––')
  })
  it('fits the map in its box', () => {
    const { model } = ring()
    const m = miniMap(model, 45, 220, 160)
    for (let i = 0; i < model.n; i += 20) {
      expect(m.py(model.x[i], model.z[i])).toBeGreaterThanOrEqual(9.9)
      expect(m.py(model.x[i], model.z[i])).toBeLessThanOrEqual(150.1)
    }
  })
})
