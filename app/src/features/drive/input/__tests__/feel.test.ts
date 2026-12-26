import { describe, expect, it } from 'vitest'
import { newCar } from '../../game/loop'
import type { CarSim } from '../../core/types'
import { feelOf, TAP_S, tapBrake } from '../feel'
import { Rumble } from '../rumble'

/** What reaches the motors over one second at 60 fps. */
function felt(o: Partial<CarSim>, tapAt = Infinity) {
  const sent: { strong: number; weak: number }[] = []
  const r = new Rumble()
  r.attach(0, { vibrationActuator: {
    playEffect: (_: string, p: { strongMagnitude: number; weakMagnitude: number }) => { sent.push({ strong: p.strongMagnitude, weak: p.weakMagnitude }); return { then: (f: () => void) => f() } },
    reset: () => Promise.resolve(),
  } } as unknown as Gamepad)
  const car = { ...newCar(), v: 60, ...o }
  const m = { strong: 0, weak: 0 }
  for (let i = 0; i < 60; i++) { feelOf(car, 0, i / 60, m); tapBrake(m, i / 60 - tapAt); r.set(m.strong, m.weak, i * 1000 / 60) }
  const say = (k: 'strong' | 'weak') => {
    const a = sent.map((s) => s[k])
    const mid = (Math.max(0, ...a) + Math.min(...a, 1)) / 2
    let beats = 0
    for (let i = 1; i < a.length; i++) if (a[i] > mid && a[i - 1] <= mid) beats++
    return { top: Math.max(0, ...a), beats }
  }
  return { strong: say('strong'), weak: say('weak'), sent }
}
const all = (s: CarSim['wheels'][0]): CarSim['wheels'] => [s, s, s, s]

describe('what the hands are told', () => {
  it('gripping on the road: nothing', () => {
    const f = felt({ slipFront: 0.9, slipRear: 0.9 })
    expect([f.strong.top, f.weak.top]).toEqual([0, 0])
  })
  it('front slip buzzes, rear slip hums, both steady', () => {
    const f = felt({ slipFront: 1.12 })
    expect(f.weak.top).toBeGreaterThan(0.25)
    expect([f.strong.top, f.weak.beats]).toEqual([0, 0])
    const r = felt({ slipRear: 1.5 })
    expect(r.strong.top).toBeGreaterThan(0.4)
    expect([r.weak.top, r.strong.beats]).toEqual([0, 0])
  })
  it('kerb, grass and locked wheels each have their own beat, and it survives the send rate', () => {
    const k = felt({ wheels: all('kerb') })
    expect(k.strong.top).toBe(0)
    expect(k.weak.beats).toBeGreaterThanOrEqual(3)
    const g = felt({ wheels: all('verge') })
    expect(g.weak.top).toBe(0)
    expect(g.strong.beats).toBeGreaterThanOrEqual(1)
    expect(g.strong.beats).toBeLessThan(k.weak.beats)
    const l = felt({ slipFront: 5, brake: 1 })
    expect(l.strong.top).toBeGreaterThan(0.6)
    expect(l.weak.top).toBeGreaterThan(0.6)
    expect(l.strong.beats).toBeGreaterThanOrEqual(3)
  })
  it('the coach taps once, on the light motor only, and never over what the car says', () => {
    const f = felt({}, 0.5)
    expect(f.sent.length).toBeGreaterThan(0)
    expect(f.sent.length).toBeLessThanOrEqual(2)
    expect(f.strong.top).toBe(0)
    expect(f.weak.top).toBeLessThan(0.5)
    for (const o of [{ wheels: all('kerb') }, { slipFront: 5, brake: 1 }, { slipFront: 1.12 }, { slipRear: 1.5 }]) expect(felt(o, 0.5).sent).toEqual(felt(o).sent)
    const m = { strong: 0, weak: 0 }
    expect(tapBrake(m, TAP_S).weak).toBe(0)
    expect(tapBrake(m, -0.1).weak).toBe(0)
  })
})
