// Turns whatever the browser reports for one gamepad into one fixed shape: standard button order, sticks -1..1, triggers 0..1.
import type { InputDevice } from '../core/types'
import { BTN, BUTTON_COUNT } from './bindings'

/**
 * standard  the browser mapped it (Chrome and Safari do this for a DualShock 4)
 * ds4-hid   raw HID order: LX LY RX L2 R2 RY, d-pad on axis 9 or buttons 14 to 17
 * ds4-linux kernel driver order: LX LY L2 RX RY R2, d-pad on axes 6 and 7
 * generic   unknown pad, no mapping: assume standard button order
 */
export type PadLayout = 'standard' | 'ds4-hid' | 'ds4-linux' | 'generic'

export interface PadState {
  lx: number; ly: number; rx: number; ry: number
  /** 0..1 as reported, before dead zones. */
  l2: number; r2: number
  /** 1 = down, standard order (see BTN). */
  down: Uint8Array
}

const SONY = 0x054c
const DS4 = [0x05c4, 0x09cc, 0x0ba0]
const DUALSENSE = [0x0ce6, 0x0df2]

/** Chrome: "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)". Firefox: "54c-9cc-Wireless Controller". */
export function parseId(id: string): { vendor: number; product: number } {
  const c = /vendor:\s*([0-9a-f]{1,4})\s+product:\s*([0-9a-f]{1,4})/i.exec(id) ?? /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i.exec(id)
  return c ? { vendor: parseInt(c[1], 16), product: parseInt(c[2], 16) } : { vendor: 0, product: 0 }
}

export function describePad(id: string): InputDevice {
  const { vendor, product } = parseId(id)
  if (vendor === SONY || /dualshock|dualsense/i.test(id)) {
    const label = DS4.includes(product) || /dualshock/i.test(id) ? 'DualShock 4'
      : DUALSENSE.includes(product) || /dualsense/i.test(id) ? 'DualSense' : 'PlayStation controller'
    return { kind: 'pad', label, family: 'playstation' }
  }
  if (vendor === 0x045e || /xbox|xinput/i.test(id)) return { kind: 'pad', label: 'Xbox controller', family: 'xbox' }
  const name = id.replace(/\(.*$/, '').replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, '').trim()
  return { kind: 'pad', label: name || 'Controller', family: 'other' }
}

/** Raw button index for each standard button, -1 = none. Triggers are read from axes, so L2 and R2 are only a fallback. */
//                      X  O  Sq Tr L1 R1 L2 R2 Sh Op L3 R3  U   D   L   R   PS  TP
const HID_BUTTONS =   [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 15, 16, 17, 12, 13]
const LINUX_BUTTONS = [0, 1, 3, 2, 4, 5, 6, 7, 8, 9, 11, 12, -1, -1, -1, -1, 10, 13]

const finite = (v: number | undefined) => (v !== undefined && Number.isFinite(v) ? v : 0)
const unit = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

export class PadReader {
  readonly id: string
  readonly device: InputDevice
  layout: PadLayout
  readonly state: PadState = { lx: 0, ly: 0, rx: 0, ry: 0, l2: 0, r2: 0, down: new Uint8Array(BUTTON_COUNT) }
  /** False when the pad has no touchpad button: restart then moves to the right stick click. */
  hasTouchpad = false
  private settled: boolean
  // A trigger that has never reported reads 0 on a -1..1 axis, which looks like half pressed. Until the value first changes
  // from that exact middle, the trigger counts as released.
  private live2L = false
  private live2R = false

  constructor(gp: Gamepad) {
    this.id = gp.id
    this.device = describePad(gp.id)
    const sony = parseId(gp.id).vendor === SONY
    this.settled = gp.mapping === 'standard' || !sony
    this.layout = gp.mapping === 'standard' ? 'standard' : !sony ? 'generic' : gp.buttons.length === 13 ? 'ds4-linux' : 'ds4-hid'
  }

  read(gp: Gamepad): PadState {
    const s = this.state, a = gp.axes
    if (!this.settled) this.settle(a)
    const raw = this.layout === 'ds4-hid' || this.layout === 'ds4-linux'
    const linux = this.layout === 'ds4-linux'
    s.lx = finite(a[0])
    s.ly = finite(a[1])
    s.rx = finite(a[linux ? 3 : 2])
    s.ry = finite(a[linux ? 4 : raw ? 5 : 3])

    const map = linux ? LINUX_BUTTONS : raw ? HID_BUTTONS : null
    for (let i = 0; i < BUTTON_COUNT; i++) {
      const b = gp.buttons[map ? map[i] : i]
      s.down[i] = b && (b.pressed || b.value > 0.5) ? 1 : 0
    }
    if (raw) this.hat(a, linux)
    const pad = gp.buttons.length > (map ? map[BTN.TOUCHPAD] : BTN.TOUCHPAD)
    this.hasTouchpad = pad && this.device.family === 'playstation'

    const li = linux ? 2 : 3, ri = linux ? 5 : 4
    const l = raw && a.length > li ? (finite(a[li]) + 1) / 2 : finite(gp.buttons[6]?.value)
    const r = raw && a.length > ri ? (finite(a[ri]) + 1) / 2 : finite(gp.buttons[7]?.value)
    if (!this.live2L && Math.abs(l - 0.5) > 0.002) this.live2L = true
    if (!this.live2R && Math.abs(r - 0.5) > 0.002) this.live2R = true
    s.l2 = this.live2L ? unit(l) : 0
    s.r2 = this.live2R ? unit(r) : 0
    return s
  }

  /** The two raw orders differ in which pair of axes rests at -1. Sticks rest at 0, so the pair gives it away. */
  private settle(a: readonly number[]) {
    const low = (i: number) => a.length > i && a[i] < -0.9
    const hid = low(3) && low(4), linux = low(2) && low(5)
    if (hid === linux) return
    const next: PadLayout = hid ? 'ds4-hid' : 'ds4-linux'
    if (next !== this.layout) { this.layout = next; this.live2L = this.live2R = false }
    this.settled = true
  }

  private hat(a: readonly number[], linux: boolean) {
    const d = this.state.down
    if (a.length >= 10 && !linux) {
      // One axis, eight directions from -1 (up) clockwise to 1; released is outside -1..1. Exactly 0 = never reported.
      const v = finite(a[9])
      if (v === 0 || v > 1.05 || v < -1.05) return
      const k = Math.round((v + 1) * 3.5)
      if (k === 7 || k <= 1) d[BTN.UP] = 1
      if (k >= 1 && k <= 3) d[BTN.RIGHT] = 1
      if (k >= 3 && k <= 5) d[BTN.DOWN] = 1
      if (k >= 5 && k <= 7) d[BTN.LEFT] = 1
    } else if (a.length >= 8) {
      if (a[6] < -0.5) d[BTN.LEFT] = 1
      if (a[6] > 0.5) d[BTN.RIGHT] = 1
      if (a[7] < -0.5) d[BTN.UP] = 1
      if (a[7] > 0.5) d[BTN.DOWN] = 1
    }
  }
}
