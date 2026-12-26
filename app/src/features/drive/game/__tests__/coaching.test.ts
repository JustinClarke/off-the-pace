import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../core/store'
import { DEFAULT_ASSISTS, type CoachNow, type CornerNote } from '../../core/types'
import { CueGate, NoteSlot, noteText, planRows, sayOf } from '../coaching'
import { applyPreset, presetOf, PRESETS } from '../presets'
import { corner } from './fakes'

const A = corner(500)
const B = corner(700, { label: 'Turn 2', brakeFrom: null })
const now = (phase: CoachNow['phase'], c: CoachNow['corner'] = A): CoachNow => ({ phase, corner: c, brakeInM: 0, brakeInS: 0, brake: 0, throttle: 0, target: 30, over: 0 })
const note = (more: Partial<CornerNote> = {}): CornerNote => ({ corner: A, kind: 'good', brakeM: 0, apexKmh: 0, powerM: 0, ...more })

describe('when the coach may beep', () => {
  it('goes forwards only through a corner, whichever way the advice wavers', () => {
    const g = new CueGate()
    const said = (['flat', 'ready', 'brake', 'ready', 'brake', 'ease', 'power', 'brake', 'ready', 'turn', 'power', 'flat'] as const).map((p, i) => g.next(now(p), i * 10))
    expect(said.filter(Boolean)).toEqual(['coach-ready', 'coach-brake', 'coach-power'])
  })
  it('still warns of the next corner when it was named while leaving the last', () => {
    const g = new CueGate()
    const said = ([['brake', A, 0], ['power', A, 80], ['power', B, 120], ['power', B, 160], ['ready', B, 200], ['brake', B, 280]] as const).map(([p, c, at]) => g.next(now(p, c), at))
    expect(said).toEqual(['coach-brake', 'coach-power', null, null, 'coach-ready', 'coach-brake'])
  })
  it('calls a second stop inside the same run of corners', () => {
    const g = new CueGate()
    const said = ([['ready', 0], ['brake', 50], ['brake', 100], ['power', 130], ['brake', 150], ['power', 170], ['brake', 260], ['brake', 270], ['power', 300]] as const).map(([p, at]) => g.next(now(p), at))
    expect(said).toEqual(['coach-ready', 'coach-brake', null, 'coach-power', null, null, 'coach-brake', null, 'coach-power'])
  })
  it('keeps corners apart when the advice looks ahead and back', () => {
    const g = new CueGate()
    expect(g.next(now('power'), 0)).toBe('coach-power')
    expect(g.next(now('ready', B), 10)).toBe('coach-ready')
    expect(g.next(now('power'), 20)).toBeNull()
    expect(g.next(now('ready', B), 30)).toBeNull()
  })
  it('starts again a lap later, and after a restart', () => {
    const g = new CueGate()
    expect(g.next(now('brake'), 0)).toBe('coach-brake')
    expect(g.next(now('brake'), 50)).toBeNull()
    expect(g.next(now('ready'), 1000)).toBe('coach-ready')
    g.reset()
    expect(g.next(now('ready'), 1010)).toBe('coach-ready')
  })
  it('asks for a lift, not the brake, where the brake is not needed', () => {
    expect(sayOf(now('ready'))).toBe('ready')
    expect(sayOf(now('ready', B))).toBe('lift')
    expect(sayOf(now('flat'))).toBe('quiet')
    expect(sayOf(null)).toBe('quiet')
  })
})

describe('notes', () => {
  it('waits for the straight, stays a moment, and goes', () => {
    const s = new NoteSlot()
    const n = note()
    s.offer(n, 0)
    expect(s.tick(0.1, 'power', false)).toBeNull()
    expect(s.tick(1, 'quiet', false)).toBe(n)
    expect(s.tick(3, 'quiet', false)).toBe(n)
    expect(s.tick(4, 'quiet', false)).toBeNull()
  })
  it('gives way to the next corner and to the words about a lap', () => {
    const s = new NoteSlot()
    s.offer(note(), 0)
    s.tick(0, 'quiet', false)
    expect(s.tick(0.5, 'ready', false)).toBeNull()
    s.offer(note(), 1)
    s.tick(1, 'brake', false)
    expect(s.tick(1.1, 'quiet', false)).toBeNull()
    s.offer(note(), 2)
    s.tick(2, 'quiet', true)
    expect(s.tick(2.1, 'quiet', false)).toBeNull()
    s.offer(note(), 3)
    expect(s.tick(12, 'quiet', false)).toBeNull()
  })
  it('does not start with the next corner too close', () => {
    const s = new NoteSlot()
    s.offer(note(), 0)
    expect(s.tick(0, 'quiet', false, 1.8)).toBeNull()
    expect(s.tick(0.1, 'quiet', false, 5)).not.toBeNull()
    expect(s.tick(1, 'quiet', false, 1.8)).not.toBeNull()
  })
  it('never shows two at once', () => {
    const s = new NoteSlot()
    const [a, b] = [note(), note({ kind: 'wide' })]
    s.offer(a, 0)
    expect(s.tick(0, 'quiet', false)).toBe(a)
    s.offer(b, 1)
    expect(s.tick(1, 'quiet', false)).toBe(a)
    expect(s.tick(2.7, 'quiet', false)).toBe(b)
  })
  it('says only what was measured', () => {
    const t = (n: Partial<CornerNote>) => noteText(note(n)).replace(/\u00a0/g, ' ')
    expect(t({ kind: 'early-brake', brakeM: -16 })).toBe('Braked 15 m early')
    expect(t({ kind: 'late-brake', brakeM: null })).toBe('Braked late')
    expect(t({ kind: 'slow-apex', apexKmh: -12.4 })).toBe('12 km/h too slow')
    expect(t({ kind: 'late-power', powerM: 31 })).toBe('Throttle 30 m late')
    expect(t({ powerM: 4 })).toBe('Good exit')
    expect(t({ powerM: null })).toBe('Good braking')
    expect(t({ powerM: null, brakeM: null })).toBe('Good corner')
  })
  it('puts a lap beside the plan in track order, and does not call quicker a fault', () => {
    const rows = planRows([note({ corner: B, brakeM: null, apexKmh: 9, powerM: -30 }), note({ brakeM: -20, apexKmh: -8, powerM: 40 })])
    expect(rows.map((r) => r.label)).toEqual(['Turn 1', 'Turn 2'])
    expect([rows[0].brake.state, rows[0].speed.state, rows[0].power.state]).toEqual(['off', 'off', 'off'])
    expect([rows[1].brake.state, rows[1].speed.state, rows[1].power.state]).toEqual(['none', 'plain', 'plain'])
  })
})

describe('how much help', () => {
  it('calls what everyone starts with Normal', () => {
    expect(presetOf(DEFAULT_ASSISTS, DEFAULT_SETTINGS)?.id).toBe('normal')
  })
  it('sets the aids together, and leaves gears, sound and controller alone', () => {
    const mine = { ...DEFAULT_SETTINGS, volume: 0.2, sensitivity: 1.3, coachSound: false }
    for (const p of PRESETS) {
      const n = applyPreset(p.id, { ...DEFAULT_ASSISTS, autoGears: false }, mine)
      expect(presetOf(n.assists, n.settings)?.id).toBe(p.id)
      expect(n.assists.autoGears).toBe(false)
      expect(n.settings).toMatchObject({ volume: 0.2, sensitivity: 1.3, coachSound: false })
    }
  })
  it('knows a mix of your own', () => {
    expect(presetOf({ ...DEFAULT_ASSISTS, abs: false }, DEFAULT_SETTINGS)).toBeNull()
  })
})
