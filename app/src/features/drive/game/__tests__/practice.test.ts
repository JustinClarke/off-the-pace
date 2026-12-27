// Corner practice as the session runs it: from the first attempt to going back to full laps.
import { afterEach, describe, expect, it } from 'vitest'
import { LapBook, type Outcome } from '../../core/book'
import type { Attempt, PracticeCorner } from '../../core/practice'
import type { Trace } from '../../core/trace'
import { DEFAULT_ASSISTS, type CarPhysics, type CarSim, type GhostPose } from '../../core/types'
import { createCar } from '../../physics'
import { PUT_BACK_S, runUp, Session, type Phase } from '../session'
import { hands, L, puppet, ring, scripted, steady } from './fakes'

const TRACK = ring()
const mod = (x: number) => ((x % L) + L) % L

function setup({ apex = 600, physics }: { apex?: number; physics?: CarPhysics } = {}) {
  const p = puppet(TRACK)
  const h = hands()
  const phases: Phase[] = []
  const starts: { best: Trace | null; car: string }[] = []
  const done: Attempt[] = []
  const laps: Outcome[] = []
  const modes: (PracticeCorner | null)[] = []
  const invalid: (string | null)[] = []
  const cues: string[] = []
  const notes: (string | null)[] = []
  const drawn: { s: number; ghost: number | null }[] = []
  let lapStarts = 0
  const car = physics ?? p.physics
  const s = new Session({
    track: TRACK, physics: car, input: h.input, camera: 'chase', start: { lat: () => 0.5, v: () => 50 }, chase: 'driver', driver: steady(), coach: scripted(apex), coachLevel: 'full', coachSound: true,
    book: new LapBook('2000_1', DEFAULT_ASSISTS, L),
    audio: { start: async () => {}, update() {}, cue: (c) => cues.push(c), setVolume() {}, suspend() {}, dispose() {} },
    view: { resize() {}, setCamera() {}, setGhostColor() {}, setGhostKind() {}, setCoach() {}, coachNow() {}, lapFlash() {}, render: (c: Readonly<CarSim>, g: GhostPose | null) => { drawn.push({ s: c.s, ghost: g && g.s }) }, stats: { cpuMs: 0, dpr: 1, calls: 0, triangles: 0 }, dispose() {} },
    on: {
      phase: (x) => phases.push(x), sector() {}, invalid: (w) => invalid.push(w), lapStart() { lapStarts++ }, lap: (_r, o) => laps.push(o), chasing() {}, camera() {}, hud() {}, note: (_n, lap) => notes.push(lap),
      practice: (c) => modes.push(c), attemptStart: (_c, best) => starts.push({ best, car: JSON.stringify(car.car) }), attempt: (a) => done.push(a),
    },
  })
  let now = 0
  const run = (secs: number, hz = 60) => { for (let i = 0; i < Math.round(secs * hz); i++) s.frame((now += 1000 / hz)) }
  const tap = (a: Parameters<typeof h.press>[0]) => { h.press(a); run(1 / 60) }
  const until = (n: number) => { for (let i = 0; done.length < n && i < 20000; i++) run(1 / 60) }
  h.c.throttle = 0.5
  return { s, h, car: car.car, phases, starts, done, laps, modes, invalid, cues, notes, drawn, run, tap, until, lapStarts: () => lapStarts, go: () => { s.begin(); run(2.4) } }
}
const coachCues = (g: ReturnType<typeof setup>) => g.cues.filter((c) => c.startsWith('coach'))
afterEach(() => localStorage.clear())

describe('practice', () => {
  it('starts moving at the coach’s speed with no count, ends, waits to be read, and starts again by itself', () => {
    const g = setup()
    g.go()
    const c = g.s.corners[0]
    const counts = g.phases.filter((p) => p === 'count').length
    g.s.practise(c)
    expect([g.car.s, g.car.v, g.s.phase]).toEqual([250, 30, 'run'])
    expect(g.modes).toEqual([c])
    expect(g.starts).toHaveLength(1)
    g.until(1)
    expect(g.done[0]).toMatchObject({ counted: true, best: true, first: true, gapS: NaN, corner: c })
    expect(g.done[0].timeS).toBeCloseTo(560 / 50, 6)
    expect(g.s.frameInfo).toMatchObject({ over: true, practice: c })
    expect(g.s.frameInfo.lapTime).toBe(g.done[0].timeS)
    g.run(PUT_BACK_S - 0.1)
    expect(g.starts).toHaveLength(1)
    expect(g.s.frameInfo.lapTime).toBe(g.done[0].timeS)
    g.run(0.2)
    expect(g.starts).toHaveLength(2)
    expect(g.s.frameInfo).toMatchObject({ over: false })
    expect(mod(g.car.s - c.start)).toBeLessThan(10)
    expect(g.phases.filter((p) => p === 'count')).toHaveLength(counts)
  })

  it('the best attempt is the ghost, with a live gap, over the start line as well', () => {
    for (const apex of [600, 100]) {
      localStorage.clear()
      const g = setup({ apex })
      g.go()
      const c = g.s.corners[0]
      expect(c.start).toBe(apex === 100 ? 950 : 250)
      g.s.practise(c)
      g.run(3)
      expect(g.drawn[g.drawn.length - 1].ghost).toBeNull()
      expect(g.s.frameInfo.delta).toBeNaN()
      g.until(1)
      const first = g.s.bestAttempt(c)
      g.h.c.throttle = 0.4
      g.run(PUT_BACK_S + 0.1)
      expect(g.starts[1].best).toBe(first)
      const at = g.drawn.length
      g.run(7)
      for (const d of g.drawn.slice(at)) expect(d.ghost).not.toBeNull()
      const { ghost } = g.drawn[g.drawn.length - 1]
      const t = g.s.attempt.time
      expect(mod(ghost! - c.start)).toBeCloseTo(t * 50, 0)
      expect(g.s.frameInfo.delta).toBeCloseTo(t - g.s.attempt.prog / 50, 2)
      g.until(2)
      expect(g.done[1]).toMatchObject({ best: false, counted: true })
      expect(g.done[1].gapS).toBeCloseTo(560 / 40 - 560 / 50, 5)
      expect(g.s.frameInfo.delta).toBe(g.done[1].gapS)
      expect(g.s.bestAttempt(c)).toBe(first)
      g.h.c.throttle = 0.7
      g.until(3)
      expect(g.done[2]).toMatchObject({ best: true, first: false })
      g.run(PUT_BACK_S + 0.1)
      expect(g.starts[3].best).toBe(g.s.bestAttempt(c))
      expect(g.starts[3].best!.timeS).toBeCloseTo(560 / 70, 6)
      expect(g.cues.filter((q) => q.startsWith('lap'))).toEqual(['lap-best', 'lap-slower', 'lap-best'])
      g.s.dispose()
      // And it is there next time.
      expect(setup({ apex }).s.bestAttempt(c)!.timeS).toBeCloseTo(8, 6)
    }
  })

  it('leaves laps exactly as they were: best, last, history, ideal and what is stored', () => {
    const g = setup()
    g.go()
    for (let i = 0; g.laps.length < 2 && i < 9000; i++) g.run(1 / 60)
    g.run(10)
    const b = g.s.book
    b.save()
    const laps = () => JSON.stringify([b.best, b.last, b.log, b.ideal, b.bestS, Object.entries(localStorage).filter(([k]) => !k.includes(':try:')).sort()])
    const was = laps()
    const lapStarts = g.lapStarts()
    g.s.practise(g.s.corners[0])
    g.h.c.throttle = 0.9
    g.until(3)
    g.h.c.throttle = 0.5
    g.run(PUT_BACK_S + 1)
    g.tap('recover')
    g.until(4)
    b.save()
    expect(laps()).toBe(was)
    expect(g.laps).toHaveLength(2)
    expect(g.lapStarts()).toBe(lapStarts)
    expect(g.notes.slice(-3)).toEqual([null, null, null])
    expect(Object.keys(localStorage).some((k) => k.includes(':try:'))).toBe(true)
    // Then full laps go on as if nothing had happened.
    g.s.leavePractice(false)
    expect(g.modes[g.modes.length - 1]).toBeNull()
    expect(g.s.practice).toBeNull()
    expect(L - g.car.s).toBeCloseTo(runUp(TRACK), 6)
    g.run(1 / 60)
    expect(g.s.frameInfo).toMatchObject({ practice: null, over: false, running: false })
    for (let i = 0; g.laps.length < 3 && i < 9000; i++) g.run(1 / 60)
    expect(b.log.n).toBe(3)
    expect(b.log.times).toHaveLength(3)
    expect(g.done).toHaveLength(4)
  })

  it('off the road, or put back on it, does not count and is not the ghost', () => {
    const g = setup()
    g.go()
    g.s.practise(g.s.corners[0])
    g.run(2)
    g.h.c.steer = 0.5
    g.run(0.2)
    g.h.c.steer = 0
    expect(g.invalid).toEqual(['off'])
    expect(g.s.frameInfo.valid).toBe(false)
    g.until(1)
    expect(g.done[0]).toMatchObject({ counted: false, why: 'off', best: false })
    expect(g.s.bestAttempt(g.s.corners[0])).toBeNull()
    g.run(PUT_BACK_S + 1)
    expect(g.s.frameInfo.valid).toBe(true)
    const s0 = g.car.s
    g.tap('recover')
    expect(Math.abs(g.car.s - s0)).toBeLessThan(2)
    g.until(2)
    expect(g.done[1]).toMatchObject({ counted: false, why: 'recover' })
    expect(g.invalid).toEqual(['off', 'recover'])
  })

  it('starts every attempt in the same state, whatever came before, with the real car', () => {
    const real = createCar(TRACK)
    const g = setup({ physics: real })
    g.go()
    g.s.practise(g.s.corners[0])
    const after = () => {
      // The same hands for half a second, to show up anything the car carries over that cannot be seen.
      Object.assign(g.h.c, { throttle: 0.6, steer: -0.1, brake: 0 })
      g.run(0.5)
      return JSON.stringify(g.car)
    }
    const first = after()
    Object.assign(g.h.c, { throttle: 1, steer: 1, shiftUp: true })
    g.run(3)
    Object.assign(g.h.c, { throttle: 0, steer: 0, shiftUp: false, brake: 1 })
    g.run(1)
    g.tap('restart')
    g.s.restart()
    expect(after()).toBe(first)
    g.run(1.3)
    g.s.again()
    expect(after()).toBe(first)
    g.tap('recover')
    g.s.restart()
    expect(after()).toBe(first)
    expect(new Set(g.starts.map((x) => x.car)).size).toBe(1)
    expect(JSON.parse(g.starts[0].car)).toMatchObject({ s: 250, v: 30, lat: 0, yawRate: 0, throttle: 0 })
  })

  it('the coach has nothing to say about the next corner once the attempt is over', () => {
    const g = setup()
    g.go()
    g.s.practise(g.s.corners[0])
    g.until(1)
    const cues = coachCues(g).length
    // On to where the next braking would begin, while the result is up.
    g.car.s = 480
    for (let i = 0; i < 60; i++) { g.run(1 / 60); expect(g.s.frameInfo.coach).toBeNull() }
    expect(coachCues(g)).toHaveLength(cues)
    g.run(PUT_BACK_S + 0.1)
    expect(g.s.frameInfo.coach).not.toBeNull()
  })

  it('nothing pressed before the car is put back reaches the next attempt', () => {
    const g = setup()
    g.go()
    g.s.practise(g.s.corners[0])
    g.until(1)
    g.h.log.length = 0
    g.run(PUT_BACK_S + 0.1)
    expect(g.h.log.filter((x) => x === 'forget')).toHaveLength(1)
  })

  it('the coach’s sounds play on every attempt', () => {
    const g = setup()
    g.go()
    g.s.practise(g.s.corners[0])
    g.until(1)
    expect(coachCues(g)).toEqual(['coach-ready', 'coach-brake', 'coach-power'])
    g.until(3)
    expect(coachCues(g)).toHaveLength(9)
    g.run(PUT_BACK_S + 0.1)
    g.run(6) // past the brakes
    g.tap('again')
    g.until(4)
    expect(coachCues(g)).toHaveLength(9 + 2 + 3)
  })
})

describe('try that again', () => {
  it('on a full lap goes to the corner just driven, and does nothing before there is one', () => {
    const g = setup()
    g.go()
    g.run(2)
    g.tap('again')
    expect(g.modes).toEqual([])
    expect(g.s.lastDriven()).toBeNull()
    for (let i = 0; mod(g.car.s) < 700 || g.car.s > 900; i++) { if (i > 9000) break; g.run(1 / 60) }
    g.tap('again')
    expect(g.modes.map((c) => c?.id)).toEqual(['1'])
    expect(g.s.phase).toBe('run')
    expect(mod(g.car.s - 250)).toBeLessThan(2)
    g.run(3)
    g.tap('again')
    expect(g.modes).toHaveLength(1)
    expect(g.starts).toHaveLength(2)
    expect(g.s.attempt.time).toBeLessThan(0.05)
  })
  it('restart does the same in practice, during an attempt and after one', () => {
    const g = setup()
    g.go()
    g.s.practise(g.s.corners[0])
    g.run(3)
    g.tap('restart')
    expect(g.starts).toHaveLength(2)
    g.until(1)
    g.run(0.3)
    g.tap('restart')
    expect(g.starts).toHaveLength(3)
    g.run(PUT_BACK_S + 0.5) // the wait of the attempt before is over with it
    expect(g.starts).toHaveLength(3)
  })
  it('does nothing while counting or paused', () => {
    const g = setup()
    g.s.begin()
    g.run(0.5)
    g.tap('again')
    g.run(3)
    g.s.pause('player')
    g.h.press('again')
    g.run(1)
    expect(g.modes).toEqual([])
  })
})

describe('interruptions in practice', () => {
  it('a pause, whoever asks for it, holds the attempt; carrying on counts down and goes on', () => {
    for (const why of ['player', 'away', 'pad'] as const) {
      const g = setup()
      g.go()
      g.s.practise(g.s.corners[0])
      g.run(4)
      const t = g.s.attempt.time
      g.s.pause(why)
      g.run(5)
      expect(g.s.attempt.time).toBe(t)
      g.s.resume()
      g.run(1)
      expect(g.s.phase).toBe('count')
      g.until(1)
      expect(g.done[0]).toMatchObject({ counted: true })
      expect(g.done[0].timeS).toBeCloseTo(11.2, 6)
      localStorage.clear()
    }
  })
  it('a pause while the result is up saves it, and carrying on counts down to a fresh attempt', () => {
    const g = setup()
    g.go()
    g.s.practise(g.s.corners[0])
    g.until(1)
    g.run(0.5)
    g.s.pause('away')
    expect(Object.keys(localStorage).some((k) => k.includes(':try:'))).toBe(true)
    g.run(5)
    expect(g.starts).toHaveLength(1)
    g.s.resume()
    expect(g.starts).toHaveLength(2)
    expect([g.car.s, g.s.phase]).toEqual([250, 'count'])
    g.run(2.4)
    expect(g.s.attempt.time).toBeLessThan(0.2)
  })
  it('from the start screen it waits for the picture; from a menu it can count down', () => {
    const g = setup()
    g.s.practise(g.s.corners[0])
    expect([g.car.s, g.s.phase]).toEqual([250, 'wait'])
    g.go()
    expect(g.s.phase).toBe('run')
    expect(g.s.attempt.running).toBe(true)
    g.s.pause('player')
    g.s.leavePractice()
    expect([g.s.phase, g.s.practice]).toEqual(['count', null])
    g.s.pause('player')
    g.s.practise(g.s.corners[0], true)
    expect([g.s.phase, g.car.s]).toEqual(['count', 250])
  })
  it('says wrong way only until the car is put back', () => {
    const g = setup()
    g.go()
    g.s.practise(g.s.corners[0])
    g.h.c.brake = 1
    g.run(3)
    expect(g.s.attempt.prog).toBeLessThan(0)
    expect(g.s.frameInfo.ghostShown).toBe(false)
    g.h.c.brake = 0
    g.until(1)
    expect(g.done[0]).toMatchObject({ counted: true })
  })
  it('other aids mean another best, and a fresh attempt', () => {
    const g = setup()
    g.go()
    const c = g.s.corners[0]
    g.s.practise(c)
    g.until(1)
    g.run(PUT_BACK_S + 2)
    g.s.pause('player')
    g.s.setBook(new LapBook('2000_1', { ...DEFAULT_ASSISTS, abs: false }, L))
    expect(g.s.bestAttempt(c)).toBeNull()
    expect(g.s.attempt.time).toBe(0)
    g.s.setBook(new LapBook('2000_1', DEFAULT_ASSISTS, L))
    expect(g.s.bestAttempt(c)!.timeS).toBeCloseTo(11.2, 6)
  })
})
