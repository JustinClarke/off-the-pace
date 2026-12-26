export interface FakePad {
  id: string; index: number; connected: boolean; mapping: string; timestamp: number
  axes: number[]; buttons: { pressed: boolean; value: number; touched: boolean }[]
  vibrationActuator?: unknown
}
export const DS4_CHROME = 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'

export function fakePad(o: Partial<Omit<FakePad, 'buttons'>> & { count?: number } = {}): FakePad {
  const { count = 18, ...rest } = o
  return {
    id: DS4_CHROME, index: 0, connected: true, mapping: 'standard', timestamp: 1, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: count }, () => ({ pressed: false, value: 0, touched: false })), ...rest,
  }
}
export function press(p: FakePad, i: number, on = true, value = on ? 1 : 0) { p.buttons[i] = { pressed: on, value, touched: on } }

export const slots: (FakePad | null)[] = [null, null, null, null]
export function installPads() {
  slots.fill(null)
  Object.defineProperty(navigator, 'getGamepads', { value: () => slots.slice(), configurable: true })
}
export function connect(p: FakePad, i = p.index) { p.index = i; slots[i] = p; window.dispatchEvent(new Event('gamepadconnected')) }
export function disconnect(i: number) { slots[i] = null; window.dispatchEvent(new Event('gamepaddisconnected')) }
