// Pad and keyboard for the time trial. The control map is in bindings.ts, the steering maths in steering.ts.
//
// USING IT
//   Driving: call poll() once a frame, and takeActions() once a frame, in either order.
//   Menus and pause: call takeActions() only. Not calling poll() is how this module knows a menu is up: Cross then means confirm and
//   does not also change gear on resume, held directions wait for a release, and rumble stops.
//   Cross always gives 'confirm', Circle 'back', the d-pad and stick 'up'.. : ignore those five while driving.
//   The d-pad's down gives 'again' while driving and 'down' in menus, never both. G gives 'again', and nothing in menus.
//   Esc and Options always give 'pause': treat it as resume or back when no car is moving.
//   DRS is a switch, not a hold: press to ask, press again or brake to cancel. A thumb can then still change gear.
//   A pad that drops out makes the controls neutral and calls onDevice(): pause the game there.
import type { Action, Controls, InputDevice, InputSettings, InputSource } from '../core/types'
import { BTN, BUTTON_COUNT } from './bindings'
import { PadReader } from './pad'
import { Rumble } from './rumble'
import { curve, deadZone, lockFor, slew, steerBy, trigger } from './steering'

export { BINDINGS, type Binding } from './bindings'
export { feelOf, tapBrake, type Motors } from './feel'

/** sensitivity 0.5 calm .. 1 .. 1.5 sharp. deadZone = share of stick travel, 0 .. 0.3. rumble 0 .. 1. */
export const DEFAULT_INPUT: InputSettings = { sensitivity: 1, deadZone: 0.08, rumble: 0.7 }

const KEYBOARD: InputDevice = { kind: 'keyboard', label: 'Keyboard', family: 'other' }
const NONE: Action[] = []
const REPEAT_FIRST = 380
const REPEAT_NEXT = 120
const MAX_QUEUE = 32
/** Just below the brake at which the physics shuts the flap itself, so the two never disagree. */
const DRS_CANCEL_BRAKE = 0.04

type Dir = 'up' | 'down' | 'left' | 'right'
const PAD_ACTIONS: readonly [number, Action][] = [
  [BTN.CROSS, 'confirm'], [BTN.CIRCLE, 'back'], [BTN.L1, 'camera'], [BTN.OPTIONS, 'pause'], [BTN.SHARE, 'recover'], [BTN.TOUCHPAD, 'restart'],
]
const KEY_DIR: Record<string, Dir> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
}
const KEY_ACTION: Record<string, Action> = {
  KeyC: 'camera', KeyR: 'restart', KeyG: 'again', KeyT: 'recover', Escape: 'pause', KeyP: 'pause', Enter: 'confirm', NumpadEnter: 'confirm', Backspace: 'back',
}

interface Pad {
  reader: PadReader
  prev: Uint8Array
  /** Take the next reading as the starting point: whatever is held then is not a press. */
  fresh: boolean
  /** Where the sticks and triggers were when last clearly moved: lx ly rx ry l2 r2 */
  ref: Float32Array
  stick: Dir | null
}

const clampTo = (v: number, lo: number, hi: number, or: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or)
const clean = (s: InputSettings): InputSettings => ({
  sensitivity: clampTo(s.sensitivity, 0.5, 1.5, 1), deadZone: clampTo(s.deadZone, 0, 0.3, 0.08), rumble: clampTo(s.rumble, 0, 1, 0.7),
})

export function createInput(settings: InputSettings = DEFAULT_INPUT, options: { keyboard?: boolean } = {}): InputSource {
  let set = clean(settings)
  const out: Controls = { steer: 0, throttle: 0, brake: 0, drs: false, shiftUp: false, shiftDown: false }
  const listeners = new Set<(d: InputDevice) => void>()
  const pads = new Map<number, Pad>()
  const rumble = new Rumble()

  let queue: Action[] = []
  let device = KEYBOARD
  let active = -1
  let menu = true
  let polled = false
  let away = false
  let disposed = false

  let ups = 0
  let downs = 0
  let drs = false
  let steer = 0 // share of the lock available now, before the cut with speed
  let byKeys = false
  let keyThrottle = 0
  let keyBrake = 0

  let navDir: Dir | null = null
  let navNext = 0

  // Keys held. `tap` keeps a key pressed and released between two frames alive for one poll.
  const held = new Set<string>()
  const tap = new Set<string>()
  let lastSide: 'left' | 'right' = 'left'

  const now = () => performance.now()
  const push = (a: Action) => {
    if (a === 'restart' || a === 'recover' || a === 'again') drs = false
    if (queue.length < MAX_QUEUE) queue.push(a)
  }
  const isDown = (a: string, b: string) => held.has(a) || held.has(b) || tap.has(a) || tap.has(b)

  function switchTo(next: InputDevice, index: number) {
    active = index
    if (next === device) return
    device = next
    listeners.forEach((fn) => fn(next))
  }

  function neutral() {
    steer = keyThrottle = keyBrake = 0
    ups = downs = 0
    drs = false
    out.steer = out.throttle = out.brake = 0
    out.drs = out.shiftUp = out.shiftDown = false
  }

  // ------------------------------------------------------------ pads

  function list(): readonly (Gamepad | null)[] {
    try { return navigator.getGamepads?.() ?? [] } catch { return [] }
  }

  /** Read every pad once: find new and lost pads, turn presses into actions, work out which pad is in use. */
  function sample() {
    const gps = list()
    let newest = -1, newestAt = -1, live: Gamepad | null = null
    for (const [i, p] of pads) {
      const gp = gps[i]
      if (gp && gp.connected !== false && gp.id === p.reader.id) continue
      pads.delete(i)
      if (i !== active) continue
      rumble.stop()
      rumble.attach(-1, null)
      neutral()
      navDir = null
      const left = pads.keys().next()
      if (left.done) switchTo(KEYBOARD, -1)
      else switchTo(pads.get(left.value)!.reader.device, left.value)
    }
    for (let i = 0; i < gps.length; i++) {
      const gp = gps[i]
      if (!gp || gp.connected === false) continue
      let p = pads.get(i)
      if (!p) {
        p = { reader: new PadReader(gp), prev: new Uint8Array(BUTTON_COUNT), fresh: true, ref: new Float32Array(6), stick: null }
        pads.set(i, p)
        // A pad only shows up because someone touched it.
        const at = gp.timestamp || 0
        if (at >= newestAt) { newest = i; newestAt = at }
      }
      p.reader.read(gp)
      if (touched(p)) switchTo(p.reader.device, i)
    }
    if (newest >= 0) switchTo(pads.get(newest)!.reader.device, newest)
    if (active >= 0) live = gps[active] ?? null
    rumble.attach(live ? active : -1, live)
    navigate()
  }

  /** Presses since the last reading. Returns whether a hand is on this pad. */
  function touched(p: Pad): boolean {
    const s = p.reader.state, d = s.down, r = p.ref
    const start = p.fresh
    let moved = false
    if (start) p.fresh = false
    else {
      for (let i = 0; i < BUTTON_COUNT; i++) {
        if (!d[i] || p.prev[i]) continue
        moved = true
        if (i === BTN.CROSS) { if (!menu) ups++ }
        else if (i === BTN.SQUARE) { if (!menu) downs++ }
        else if (i === BTN.TRIANGLE) { if (!menu) drs = !drs }
        else if (i === BTN.DOWN) { if (!menu) push('again') }
        else if (i === BTN.R3 && !p.reader.hasTouchpad) push('restart')
        if (i === BTN.TOUCHPAD && !p.reader.hasTouchpad) continue
        for (const [b, a] of PAD_ACTIONS) if (b === i) push(a)
      }
    }
    p.prev.set(d)
    // Drift and noise stay far below 0.2; a thumb does not.
    if (start || moved || Math.abs(s.lx - r[0]) > 0.2 || Math.abs(s.ly - r[1]) > 0.2 || Math.abs(s.rx - r[2]) > 0.2
      || Math.abs(s.ry - r[3]) > 0.2 || Math.abs(s.l2 - r[4]) > 0.2 || Math.abs(s.r2 - r[5]) > 0.2) {
      r[0] = s.lx; r[1] = s.ly; r[2] = s.rx; r[3] = s.ry; r[4] = s.l2; r[5] = s.r2
      return !start
    }
    return false
  }

  // ------------------------------------------------------------ menus

  function padDir(): Dir | null {
    const p = pads.get(active)
    if (!p) return null
    const s = p.reader.state, d = s.down
    if (d[BTN.UP]) return 'up'
    if (d[BTN.DOWN]) return 'down'
    if (d[BTN.LEFT]) return 'left'
    if (d[BTN.RIGHT]) return 'right'
    const m = Math.max(Math.abs(s.lx), Math.abs(s.ly))
    if (m < 0.4) p.stick = null
    else if (m > 0.6) {
      // Keep the direction near a diagonal: change only when the other axis clearly wins.
      const side: Dir = s.lx < 0 ? 'left' : 'right', way: Dir = s.ly < 0 ? 'up' : 'down'
      const sideways = p.stick === 'left' || p.stick === 'right'
      const wide = Math.abs(s.lx) > Math.abs(s.ly) * (sideways ? 0.8 : 1.25)
      p.stick = wide ? side : way
    }
    return p.stick
  }

  function keyDir(): Dir | null {
    let d: Dir | null = null
    held.forEach((c) => { d = KEY_DIR[c] ?? d })
    return d
  }

  function navigate() {
    const key = keyDir()
    const dir = key ?? padDir()
    if (dir === null) { navDir = null; return }
    const t = now()
    if (dir !== navDir) {
      navDir = dir
      navNext = t + REPEAT_FIRST
      // While driving this button already means 'again'. It still counts as held, so a menu opening now waits for its release.
      if (menu || key || dir !== 'down' || !pads.get(active)!.reader.state.down[BTN.DOWN]) push(dir)
    } else if (menu && t >= navNext) { navNext = t + REPEAT_NEXT; push(dir) }
  }

  // ------------------------------------------------------------ keyboard

  /** Text fields keep every key. Sliders and lists in a menu keep the ones they need; while driving nothing but a text field does. */
  function belongsToPage(e: KeyboardEvent): boolean {
    const t = e.target
    if (!(t instanceof HTMLElement)) return false
    if (t.isContentEditable || t.tagName === 'TEXTAREA') return true
    const type = t.tagName === 'INPUT' ? (t as HTMLInputElement).type : ''
    const box = type === 'range' || type === 'checkbox' || type === 'radio' || type === 'button' || type === 'submit' || type === 'color'
    if (t.tagName === 'INPUT' && !box) return true
    if (!menu) return false
    if (t.tagName === 'SELECT') return e.code !== 'Escape'
    if (type === 'range') return e.code === 'ArrowLeft' || e.code === 'ArrowRight'
    // A focused button is pressed by the browser itself: do not confirm twice.
    const press = e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space'
    return press && (box || t.tagName === 'BUTTON' || t.tagName === 'A' || t.tagName === 'SUMMARY' || t.getAttribute('role') === 'button')
  }

  function onKeyDown(e: KeyboardEvent) {
    // macOS never sends the key up for a key held together with Cmd: let go of everything instead.
    if (e.metaKey || e.ctrlKey || e.altKey) { held.clear(); return }
    if (belongsToPage(e)) return
    const c = e.code
    const dir = KEY_DIR[c], act = KEY_ACTION[c]
    const gear = c === 'KeyE' || c === 'KeyQ'
    if (!dir && !act && !gear && c !== 'Space') return
    if (menu && act === 'again') return
    e.preventDefault()
    if (e.repeat || held.has(c)) return
    held.add(c)
    tap.add(c)
    if (!menu && active >= 0) rumble.stop()
    switchTo(KEYBOARD, active)
    if (dir) {
      if (dir === 'left' || dir === 'right') lastSide = dir
      navDir = dir
      navNext = now() + REPEAT_FIRST
      push(dir)
    } else if (act) push(act)
    else if (!menu) {
      if (c === 'KeyE') ups++
      else if (c === 'KeyQ') downs++
      else drs = !drs
    }
  }

  function onKeyUp(e: KeyboardEvent) {
    // A focused button fires on the release of Space: it must not while driving.
    if (e.code === 'Space' && !menu && held.has('Space')) e.preventDefault()
    held.delete(e.code)
  }

  /** The window lost focus: nothing is held any more, and what is held on the way back is not a new press. */
  function onAway() {
    away = true
    held.clear()
    tap.clear()
    keyThrottle = keyBrake = 0
    if (byKeys) steer = 0
    ups = downs = 0
    navDir = null
    rumble.stop()
    pads.forEach((p) => { p.fresh = true })
  }
  const onBack = () => { away = false }
  const onVisible = () => { if (document.hidden) onAway(); else onBack() }
  const onPads = () => sample()

  if (options.keyboard !== false) {
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
  }
  window.addEventListener('blur', onAway)
  window.addEventListener('focus', onBack)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('gamepadconnected', onPads)
  window.addEventListener('gamepaddisconnected', onPads)
  sample()

  return {
    poll(dt, speed) {
      if (disposed) return out
      menu = false
      polled = true
      sample()
      const v = Number.isFinite(speed) ? speed : 0
      const step = dt > 0 ? dt : 0

      const p = pads.get(active)
      const stick = p ? curve(deadZone(p.reader.state.lx, set.deadZone), set.sensitivity) : 0
      const padThrottle = p ? trigger(p.reader.state.r2) : 0
      const padBrake = p ? trigger(p.reader.state.l2) : 0

      // Both hands count: whichever asks for more wins, so nothing is lost when moving from one device to the other.
      const l = isDown('ArrowLeft', 'KeyA'), r = isDown('ArrowRight', 'KeyD')
      const key = l && r ? (lastSide === 'left' ? -1 : 1) : l ? -1 : r ? 1 : 0
      if (key !== 0) byKeys = true
      else if (stick !== 0) byKeys = false
      steer = steerBy(steer, stick, key, byKeys, step, v, set.sensitivity)

      keyThrottle = slew(keyThrottle, isDown('ArrowUp', 'KeyW') ? 1 : 0, step, 1 / 0.15, 1 / 0.06)
      keyBrake = slew(keyBrake, isDown('ArrowDown', 'KeyS') ? 1 : 0, step, 1 / 0.12, 1 / 0.05)
      tap.clear()

      out.steer = steer * lockFor(v, set.sensitivity)
      out.throttle = Math.max(padThrottle, keyThrottle)
      out.brake = Math.max(padBrake, keyBrake)
      if (out.brake > DRS_CANCEL_BRAKE) drs = false
      out.drs = drs
      out.shiftUp = ups > 0
      out.shiftDown = downs > 0
      if (ups > 0) ups--
      if (downs > 0) downs--
      return out
    },

    takeActions() {
      if (disposed) return NONE
      if (!polled && !menu) {
        menu = true
        ups = downs = 0
        drs = false
        rumble.stop()
        // A corner held into the pause menu must not run through its entries.
        navNext = Infinity
      }
      polled = false
      sample()
      if (menu) tap.clear()
      if (queue.length === 0) return NONE
      const q = queue
      queue = []
      return q
    },

    device: () => device,
    onDevice(fn) {
      listeners.add(fn)
      return () => { listeners.delete(fn) }
    },
    rumble(strong, weak) {
      if (disposed || away || device.kind !== 'pad') return
      rumble.set(strong * set.rumble, weak * set.rumble, now())
    },
    configure(s) { set = clean(s) },
    forget() {
      drs = false
      ups = downs = 0
    },
    dispose() {
      if (disposed) return
      disposed = true
      rumble.stop()
      neutral()
      queue = []
      listeners.clear()
      held.clear()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onAway)
      window.removeEventListener('focus', onBack)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('gamepadconnected', onPads)
      window.removeEventListener('gamepaddisconnected', onPads)
    },
  }
}
