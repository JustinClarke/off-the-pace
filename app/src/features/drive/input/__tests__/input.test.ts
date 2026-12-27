import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InputDevice, InputSource } from '../../core/types'
import { BTN } from '../bindings'
import { createInput, DEFAULT_INPUT } from '../index'
import { connect, disconnect, fakePad, installPads, press, slots } from './fakePad'

let input: InputSource
let clock = 0

beforeEach(() => {
  clock = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  installPads()
})
afterEach(() => { input?.dispose(); document.body.innerHTML = ''; vi.restoreAllMocks() })

const key = (code: string, type: 'keydown' | 'keyup' = 'keydown', o: KeyboardEventInit = {}, on: EventTarget = window) => {
  const e = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...o })
  on.dispatchEvent(e)
  return e
}
/** One driving frame, in the order a page would do it. */
const frame = (hz: number, speed = 60) => { clock += 1000 / hz; const c = { ...input.poll(1 / hz, speed) }; return { c, a: input.takeActions() } }
const menuFrame = (hz: number) => { clock += 1000 / hz; return input.takeActions() }

describe.each([60, 120])('at %i Hz', (hz) => {
  const frames = (s: number) => Math.round(s * hz)

  it('reads a standard pad with no added delay', () => {
    input = createInput()
    const p = fakePad(); connect(p)
    expect(input.device()).toMatchObject({ kind: 'pad', label: 'DualShock 4', family: 'playstation' })
    frame(hz)
    p.axes[0] = 1; press(p, BTN.R2)
    const { c } = frame(hz)
    expect(c.throttle).toBe(1)
    expect(c.steer).toBeGreaterThan(0)
    for (let i = 0; i < frames(0.25); i++) frame(hz)
    const held = frame(hz).c.steer
    p.axes[0] = 0
    for (let i = 0; i < frames(0.1); i++) frame(hz)
    expect(held).toBeGreaterThan(0.3)
    expect(frame(hz).c.steer).toBe(0)
  })

  it('gives each press once as an action and once as a gear change', () => {
    input = createInput()
    const p = fakePad(); connect(p); frame(hz)
    press(p, BTN.CROSS)
    const got = [frame(hz), frame(hz), frame(hz)]
    expect(got.map((g) => g.c.shiftUp)).toEqual([true, false, false])
    expect(got.flatMap((g) => g.a)).toEqual(['confirm'])
    press(p, BTN.CROSS, false); press(p, BTN.SQUARE)
    expect(frame(hz).c.shiftDown).toBe(true)
    expect(frame(hz).c.shiftDown).toBe(false)
  })

  it('works out which pad button does what', () => {
    input = createInput()
    const p = fakePad(); connect(p); frame(hz)
    for (const [b, a] of [[BTN.CIRCLE, 'back'], [BTN.L1, 'camera'], [BTN.OPTIONS, 'pause'], [BTN.SHARE, 'recover'], [BTN.TOUCHPAD, 'restart']] as const) {
      press(p, b)
      expect([...frame(hz).a, ...frame(hz).a]).toEqual([a])
      press(p, b, false); frame(hz)
    }
  })

  it('Cross in the pause menu confirms and does not change gear on resume, whichever call comes first', () => {
    for (const pollFirst of [true, false]) {
      input = createInput()
      const p = fakePad(); connect(p); frame(hz)
      press(p, BTN.OPTIONS)
      expect(frame(hz).a).toEqual(['pause'])
      press(p, BTN.OPTIONS, false)
      for (let i = 0; i < 5; i++) expect(menuFrame(hz)).toEqual([])
      press(p, BTN.CROSS)
      expect(menuFrame(hz)).toEqual(['confirm'])
      if (!pollFirst) menuFrame(hz)
      expect(input.poll(1 / hz, 60).shiftUp).toBe(false)
      expect(frame(hz).c.shiftUp).toBe(false)
      input.dispose()
      slots.fill(null)
    }
  })

  it('d-pad and stick step through a menu, then repeat', () => {
    input = createInput()
    const p = fakePad(); connect(p)
    menuFrame(hz)
    press(p, BTN.DOWN)
    let n = 0
    for (let i = 0; i < frames(0.35); i++) n += menuFrame(hz).length
    expect(n).toBe(1)
    for (let i = 0; i < frames(0.65); i++) n += menuFrame(hz).length
    expect(n).toBeGreaterThanOrEqual(5)
    expect(n).toBeLessThanOrEqual(7)
    press(p, BTN.DOWN, false); menuFrame(hz)
    p.axes[1] = -0.9
    expect(menuFrame(hz)).toEqual(['up'])
    p.axes[1] = -0.5
    expect(menuFrame(hz)).toEqual([])
    p.axes[1] = 0; menuFrame(hz); p.axes[1] = -0.9
    expect(menuFrame(hz)).toEqual(['up'])
  })

  it('d-pad down tries again while driving and moves in menus, never both, and is not carried from one to the other', () => {
    input = createInput()
    const p = fakePad(); connect(p); frame(hz)
    press(p, BTN.DOWN)
    const got: string[] = []
    for (let i = 0; i < hz; i++) got.push(...frame(hz).a)
    expect(got).toEqual(['again'])
    // Still held as the menu opens: nothing until it is let go and pressed again.
    for (let i = 0; i < hz; i++) expect(menuFrame(hz)).toEqual([])
    press(p, BTN.DOWN, false); menuFrame(hz)
    press(p, BTN.DOWN)
    expect(menuFrame(hz)).toEqual(['down'])
    expect(frame(hz).a).toEqual([])
    press(p, BTN.DOWN, false); frame(hz)
    p.axes[1] = 0.9 // the stick is not the button
    expect([...frame(hz).a, ...frame(hz).a]).not.toContain('again')
  })

  it('G tries again while driving, and nothing in a menu', () => {
    input = createInput()
    menuFrame(hz)
    key('KeyG'); key('KeyG', 'keyup')
    expect(menuFrame(hz)).toEqual([])
    frame(hz)
    key('KeyG')
    expect([...frame(hz).a, ...frame(hz).a]).toEqual(['again'])
  })

  it('forgets a switch left on and a gear change still waiting when the car is moved', () => {
    input = createInput()
    const p = fakePad(); connect(p); frame(hz)
    press(p, BTN.TRIANGLE)
    expect(frame(hz).c.drs).toBe(true)
    key('KeyE'); key('KeyE', 'keyup')
    input.forget()
    expect(input.poll(1 / hz, 60)).toMatchObject({ drs: false, shiftUp: false })
  })

  it('a corner held into the pause menu does not run through it', () => {
    input = createInput()
    const p = fakePad(); connect(p); frame(hz)
    p.axes[0] = 1
    for (let i = 0; i < hz; i++) frame(hz)
    const got = []
    for (let i = 0; i < hz * 2; i++) got.push(...menuFrame(hz))
    expect(got).toEqual([])
  })

  it('goes neutral and tells the page when the pad drops out mid-corner', () => {
    input = createInput()
    const p = fakePad(); connect(p); frame(hz)
    p.axes[0] = -1; press(p, BTN.R2); press(p, BTN.TRIANGLE)
    for (let i = 0; i < 20; i++) frame(hz)
    expect(input.poll(1 / hz, 60)).toMatchObject({ throttle: 1, drs: true })
    const seen: InputDevice[] = []
    input.onDevice((d) => seen.push(d))
    slots[0] = null // no event at all: the reading alone must be enough
    expect(input.poll(1 / hz, 60)).toMatchObject({ steer: 0, throttle: 0, brake: 0, drs: false })
    expect(seen.map((d) => d.kind)).toEqual(['keyboard'])
    connect(p)
    expect(seen.map((d) => d.kind)).toEqual(['keyboard', 'pad'])
    expect(frame(hz).a).toEqual(['left']) // held stick counts as a direction, buttons held on arrival do not
  })

  it('uses the pad last touched, and drift does not steal it', () => {
    input = createInput()
    const a = fakePad(), b = fakePad({ id: 'Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)', count: 17 })
    connect(a, 0); connect(b, 1); frame(hz)
    expect(input.device().family).toBe('xbox')
    press(a, BTN.R2, true, 0.5); frame(hz)
    expect(input.device().family).toBe('playstation')
    for (let i = 0; i < hz; i++) { b.axes[0] = 0.06 * Math.sin(i); frame(hz) }
    expect(input.device().family).toBe('playstation')
    press(b, BTN.L1)
    expect(frame(hz).a).toEqual(['camera'])
    expect(input.device().family).toBe('xbox')
    press(b, BTN.R3)
    expect(frame(hz).a).toEqual(['restart'])
    disconnect(1)
    expect(input.device().family).toBe('playstation')
  })

  it('DRS is a switch that braking cancels', () => {
    input = createInput()
    const p = fakePad(); connect(p); frame(hz)
    press(p, BTN.TRIANGLE)
    expect(frame(hz).c.drs).toBe(true)
    press(p, BTN.TRIANGLE, false)
    expect(frame(hz).c.drs).toBe(true)
    press(p, BTN.L2)
    expect(frame(hz).c.drs).toBe(false)
    press(p, BTN.L2, false)
    expect(frame(hz).c.drs).toBe(false)
  })

  it('ramps keys, and a tap at speed is a small correction', () => {
    input = createInput()
    frame(hz)
    key('ArrowUp'); key('KeyA')
    const first = frame(hz).c
    expect(first.throttle).toBeGreaterThan(0)
    expect(first.throttle).toBeLessThan(0.3)
    for (let i = 1; i < frames(0.06); i++) frame(hz, 83)
    key('KeyA', 'keyup')
    expect(Math.abs(input.poll(0, 83).steer)).toBeLessThan(0.07)
    for (let i = 0; i < frames(0.2); i++) frame(hz, 83)
    const c = frame(hz, 83).c
    expect(c.steer).toBe(0)
    expect(c.throttle).toBe(1)
  })

  it('a tap shorter than a frame still counts, once', () => {
    input = createInput()
    frame(hz)
    key('KeyD'); key('KeyD', 'keyup'); key('KeyE'); key('KeyE', 'keyup'); key('KeyC'); key('KeyC', 'keyup')
    const f = frame(hz)
    expect(f.c.steer).toBeGreaterThan(0)
    expect(f.c.shiftUp).toBe(true)
    expect(f.a).toEqual(['right', 'camera'])
    const g = frame(hz)
    expect(g.c.shiftUp).toBe(false)
    expect(g.a).toEqual([])
  })
})

it('steers the same path at 30, 60, 120 and 240 Hz', () => {
  const run = (hz: number) => {
    input = createInput()
    const p = fakePad(); connect(p); input.poll(1 / hz, 80)
    const at: number[] = []
    for (let i = 1; i <= hz * 0.6; i++) {
      const t = (i - 1) / hz
      p.axes[0] = t < 0.2 - 1e-9 ? 0.9 : t < 0.4 - 1e-9 ? -0.7 : 0
      const s = input.poll(1 / hz, 80).steer
      if (i % (hz / 10) === 0) at.push(s)
    }
    input.dispose(); slots.fill(null)
    return at
  }
  const ref = run(240)
  for (const hz of [30, 60, 120]) run(hz).forEach((s, i) => expect(s).toBeCloseTo(ref[i], 6))
  expect(ref[1]).toBeGreaterThan(0.2)
  expect(ref[3]).toBeLessThan(-0.1)
})

describe('raw DualShock 4 layouts', () => {
  const rawId = '54c-9cc-Wireless Controller'

  it('HID order: no brake at the start, whether triggers read 0 or -1', () => {
    for (const rest of [0, -1]) {
      input = createInput()
      const p = fakePad({ id: rawId, mapping: '', count: 14, axes: [0, 0, 0, rest, rest, 0, 0, 0, 0, 1.2857] }); connect(p)
      expect(input.poll(1 / 60, 0)).toMatchObject({ throttle: 0, brake: 0 })
      p.axes[4] = -0.6
      expect(input.poll(1 / 60, 0).throttle).toBeCloseTo((0.2 - 0.04) / 0.92, 5)
      expect(input.poll(1 / 60, 0).brake).toBe(0)
      input.takeActions()
      p.axes[3] = -1; p.axes[9] = 1 / 7 // the fifth of eight directions: down
      expect(input.takeActions()).toEqual(['down'])
      p.axes[9] = 1.2857
      press(p, 1) // raw 1 = Cross
      expect(input.takeActions()).toEqual(['confirm'])
      press(p, 13)
      expect(input.takeActions()).toEqual(['restart'])
      input.dispose(); slots.fill(null)
    }
  })

  it('kernel order is recognised by which axes rest at -1', () => {
    input = createInput()
    const p = fakePad({ id: rawId, mapping: '', count: 14, axes: [0, 0, 0, 0, 0, 0, 0, 0] }); connect(p)
    expect(input.poll(1 / 60, 0)).toMatchObject({ throttle: 0, brake: 0 })
    p.axes[2] = -1; p.axes[5] = -1
    expect(input.poll(1 / 60, 0)).toMatchObject({ throttle: 0, brake: 0 })
    p.axes[5] = 1
    expect(input.poll(1 / 60, 0)).toMatchObject({ throttle: 1, brake: 0 })
  })

  it('a mapped pad whose triggers read exactly half before the first report is not braking', () => {
    input = createInput()
    const p = fakePad(); press(p, 6, true, 0.5); press(p, 7, true, 0.5); connect(p)
    expect(input.poll(1 / 60, 0)).toMatchObject({ throttle: 0, brake: 0 })
    press(p, 7, true, 0.75)
    expect(input.poll(1 / 60, 0).throttle).toBeGreaterThan(0.7)
  })
})

describe('keyboard manners', () => {
  it('leaves typing, Cmd and Ctrl alone', () => {
    input = createInput(); frame(60)
    document.body.innerHTML = '<input id="a"><textarea id="b"></textarea>'
    for (const id of ['a', 'b']) expect(key('KeyR', 'keydown', {}, document.getElementById(id)!).defaultPrevented).toBe(false)
    expect(key('KeyR', 'keydown', { metaKey: true }).defaultPrevented).toBe(false)
    expect(key('KeyC', 'keydown', { ctrlKey: true }).defaultPrevented).toBe(false)
    expect(frame(60).a).toEqual([])
  })
  it('lets go when Cmd goes down, because macOS never reports the release', () => {
    input = createInput(); frame(60)
    key('ArrowUp'); frame(60)
    key('MetaLeft', 'keydown', { metaKey: true })
    for (let i = 0; i < 10; i++) frame(60)
    expect(frame(60).c.throttle).toBe(0)
  })
  it('stops the page scrolling, ignores auto-repeat', () => {
    input = createInput(); frame(60)
    for (const c of ['ArrowUp', 'ArrowDown', 'Space']) expect(key(c).defaultPrevented).toBe(true)
    frame(60)
    expect(key('KeyR').defaultPrevented).toBe(true)
    key('KeyR', 'keydown', { repeat: true })
    expect(frame(60).a).toEqual(['restart'])
  })
  it('a focused button: the browser presses it in a menu, never while driving', () => {
    input = createInput()
    document.body.innerHTML = '<button id="a">Go</button>'
    const b = document.getElementById('a')!
    menuFrame(60)
    expect(key('Enter', 'keydown', {}, b).defaultPrevented).toBe(false)
    expect(menuFrame(60)).toEqual([])
    frame(60)
    expect(key('Space', 'keydown', {}, b).defaultPrevented).toBe(true)
    expect(key('Space', 'keyup', {}, b).defaultPrevented).toBe(true)
    expect(frame(60).c.drs).toBe(true)
  })
  it('clears held keys on blur', () => {
    input = createInput(); frame(60)
    key('ArrowUp'); key('ArrowLeft'); for (let i = 0; i < 20; i++) frame(60)
    window.dispatchEvent(new Event('blur'))
    for (let i = 0; i < 20; i++) frame(60)
    expect(frame(60).c).toMatchObject({ steer: 0, throttle: 0 })
  })
  it('the last side pressed wins when both are held', () => {
    input = createInput(); frame(60)
    key('ArrowLeft'); for (let i = 0; i < 20; i++) frame(60)
    key('ArrowRight'); for (let i = 0; i < 40; i++) frame(60)
    expect(frame(60).c.steer).toBeGreaterThan(0)
    key('ArrowRight', 'keyup'); for (let i = 0; i < 40; i++) frame(60)
    expect(frame(60).c.steer).toBeLessThan(0)
  })
})

describe('rumble', () => {
  const motor = (settle: 'now' | 'never' | 'reject' | 'throw') => {
    const playEffect = vi.fn((...args: [string, object]) => {
      void args
      if (settle === 'throw') throw new Error('no')
      return settle === 'now' ? Promise.resolve('complete') : settle === 'reject' ? Promise.reject(new Error('no')) : new Promise(() => {})
    })
    return { effects: ['dual-rumble'], playEffect, reset: vi.fn(() => Promise.resolve('complete')) }
  }
  it.each([60, 120])('is throttled at %i Hz, keeps peaks, and stops', async (hz) => {
    input = createInput({ ...DEFAULT_INPUT, rumble: 1 })
    const m = motor('now')
    const p = fakePad(); connect(p); frame(hz)
    // Chrome gives a new actuator object from one reading to the next.
    Object.defineProperty(p, 'vibrationActuator', { get: () => ({ ...m }) })
    for (let i = 0; i < hz; i++) { frame(hz); input.rumble(i === 30 ? 1 : 0.2, 0.1); await Promise.resolve() }
    expect(m.playEffect.mock.calls.length).toBeGreaterThan(8)
    expect(m.playEffect.mock.calls.length).toBeLessThanOrEqual(17)
    expect(m.reset).not.toHaveBeenCalled()
    menuFrame(hz); menuFrame(hz)
    expect(m.reset).toHaveBeenCalledTimes(1)
  })
  it('never piles up promises that do not settle, and recovers', () => {
    input = createInput()
    const m = motor('never')
    connect(fakePad({ vibrationActuator: m }))
    for (let i = 0; i < 60; i++) { frame(60); input.rumble(1, 1) }
    expect(m.playEffect.mock.calls.length).toBeLessThanOrEqual(4)
  })
  it.each(['reject', 'throw'] as const)('swallows errors: %s', async (how) => {
    input = createInput()
    connect(fakePad({ vibrationActuator: motor(how) })); frame(60)
    expect(() => input.rumble(1, 1)).not.toThrow()
    await Promise.resolve()
  })
  it('stops on blur and dispose, and stays quiet while away', () => {
    input = createInput()
    const m = motor('now')
    connect(fakePad({ vibrationActuator: m })); frame(60)
    input.rumble(1, 1); window.dispatchEvent(new Event('blur'))
    expect(m.reset).toHaveBeenCalledTimes(1)
    clock += 500; input.rumble(1, 1)
    expect(m.playEffect).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('focus')); input.rumble(1, 1)
    expect(m.playEffect).toHaveBeenCalledTimes(2)
    input.dispose()
    expect(m.reset).toHaveBeenCalledTimes(2)
  })
  it('does nothing without a motor or on the keyboard', () => {
    input = createInput()
    expect(() => input.rumble(1, 1)).not.toThrow()
    connect(fakePad()); expect(() => input.rumble(1, 1)).not.toThrow()
  })
})
