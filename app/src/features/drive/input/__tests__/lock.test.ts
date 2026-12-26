// The steering cut against the real car: full stick must reach the front tyres' peak at every speed, and not go far past it.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { buildTrack } from '../../../replay/onboard/track'
import type { DriveTrackFile } from '../../core/types'
import { createCar, SPEC } from '../../physics'
import { CAR, lockFor } from '../steering'

const RACE = resolve(__dirname, '../../../../../public/data/replay/2023_16/race.json')

it.skipIf(!existsSync(RACE))('full stick finds the limit at every speed', () => {
  expect(CAR.maxAngle).toBe(SPEC.lock)
  const { track } = JSON.parse(readFileSync(RACE, 'utf8'))
  const model = buildTrack(track)
  for (const a of [model.halfL, model.halfR, model.vergeL, model.vergeR]) a.fill(1e5)
  for (const v of [20, 30, 40, 50, 60, 70, 80]) {
    const phys = createCar({ file: { track } as DriveTrackFile, model }, { traction: 'high', abs: true, stability: false, autoGears: true })
    phys.reset(0, 0, v)
    const c = { steer: 0, throttle: 0, brake: 0, drs: false, shiftUp: false, shiftDown: false }
    while (phys.car.slipFront < 1 && c.steer < 1) {
      c.steer += 1 / 2400
      c.throttle = Math.min(1, Math.max(0, (v - phys.car.v) * 0.6 + 0.25))
      phys.step(c)
    }
    const ratio = lockFor(v) / c.steer
    expect(ratio, `${v} m/s: peak at ${c.steer.toFixed(3)}`).toBeGreaterThan(1.05)
    expect(ratio, `${v} m/s: peak at ${c.steer.toFixed(3)}`).toBeLessThan(1.4)
  }
})
