import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CarSim } from '../../core/types'
import { buildGraph, type Graph } from '../graph'

const params = new Map<string, { value: number }>()
const node = { parameters: { get: (n: string) => { if (!params.has(n)) params.set(n, { value: 0 }); return params.get(n)! } }, connect() {}, disconnect() {}, port: { postMessage() {}, close() {} } }
const ctx = () => ({ audioWorklet: { addModule: () => Promise.resolve() }, createGain: () => ({ connect() {}, disconnect() {} }) }) as unknown as BaseAudioContext
const car = (): CarSim => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, v: 50, vLat: 0, yawRate: 0, ax: 0, ay: 0, steer: 0, spin: 0, gear: 5, rpm: 11000, throttle: 1, brake: 0, drsOpen: 0, drsAllowed: false, s: 0, lat: 0, slipFront: 0, slipRear: 0, wheels: ['road', 'road', 'road', 'road'], hit: 0 })
const DT = 1 / 60
const v = (n: string) => params.get(n)!.value
let g: Graph, c: CarSim
const go = () => { c.x += c.v * DT; g.update(c, DT) }

beforeEach(async () => {
  params.clear()
  vi.stubGlobal('AudioWorkletNode', function () { return node })
  g = await buildGraph(ctx()); c = car(); go(); go()
})
afterEach(() => { vi.unstubAllGlobals() })

it('counts gear changes up and down, but not being put back on the track', () => {
  c.gear = 6; go(); expect(v('shift')).toBe(1)
  c.gear = 5; go(); expect(v('shift')).toBe(-2)
  c.gear = 1; c.x += 300; c.v = 10; go(); expect(v('shift')).toBe(-2)
})
it('thuds once for a knock, even when car.hit was missed, and never for hard braking or a restart', () => {
  c.hit = 8; go(); go(); expect(v('hit')).toBe(1)
  c.hit = 0; for (let i = 0; i < 20; i++) go()
  c.v -= 12; go(); expect(v('hit')).toBe(2)
  for (let i = 0; i < 30; i++) { c.v -= 60 * DT; go() }
  c.x += 500; c.v = 70; go()
  expect(v('hit')).toBe(2)
})
it('ignores values that are not numbers', () => {
  c.rpm = NaN; c.slipFront = Infinity; g.update(c, DT)
  expect(v('rpm')).toBe(11000); expect(v('slipF')).toBe(0)
})
