// @vitest-environment node
// A computer driver round Suzuka through the real Controls, 60 times a second, against the ghost.
import { describe, expect, it } from 'vitest'
import { curve, lockFor } from '../../input/steering'
import { DEFAULT_ASSISTS, type Assists } from '../../core/types'
import { createCar, SPEC } from '../index'
import { idle, lap, loadSuzuka, plan, smoothLine, type LapResult } from './autopilot'

const REAL = 94.183
const { t, ghost, real, line: cars } = loadSuzuka()
const m = t.model
const line = smoothLine(m)

describe.skipIf(!real)('a lap of Suzuka', () => {
  const drive = (use: number, a: Assists = DEFAULT_ASSISTS, drs = false, on = line) => lap(createCar(t, a), m, plan(m, on, SPEC, use), SPEC, drs)

  it('default aids: clean, and within 0 to 4% of the real lap', () => {
    const rows: string[] = []
    let good: LapResult | null = null
    for (const use of [0.85, 0.9, 0.94, 0.97, 1]) {
      const r = drive(use)
      rows.push(`${use}: ${r.time.toFixed(2)} s, off ${r.off.toFixed(2)} s, hits ${r.hits}, rear slip ${r.maxSlip.toFixed(2)} ${r.why}`)
      expect(r.clean).toBe(true)
      expect(r.hits).toBe(0)
      if (use === 0.94) good = r
    }
    const r = good!
    expect(r.off).toBe(0)
    expect(r.time).toBeGreaterThan(REAL)
    expect(r.time).toBeLessThan(REAL * 1.04)
    const drsLap = drive(0.94, DEFAULT_ASSISTS, true)
    rows.push(`with DRS ${drsLap.time.toFixed(2)}`)
    // The real cars' line, as exported.
    const q = drive(0.94, DEFAULT_ASSISTS, false, cars)
    rows.push(`real cars' line ${q.time.toFixed(2)} s, off ${q.off.toFixed(2)} s, hits ${q.hits} ${q.why}`)
    expect(q.hits).toBe(0)
    expect(q.time).toBeGreaterThan(REAL)
    expect(q.time).toBeLessThan(REAL * 1.04)
    if (ghost) {
      const at = new Float64Array(r.v.length)
      for (let i = 0, j = 0; i < at.length; i++) {
        while (j < ghost.s.length - 2 && ghost.s[j + 1] < i) j++
        at[i] = ghost.v[j] + ((ghost.v[j + 1] - ghost.v[j]) * (i - ghost.s[j])) / Math.max(1e-6, ghost.s[j + 1] - ghost.s[j])
      }
      const corners = t.file.track.corners
      corners.forEach((c, i) => {
        // From just before the marker to 90 m past it or the next corner: the slowest point is often after the marker.
        const to = Math.min(c.s + 90, corners[i + 1]?.s ?? Infinity, at.length)
        const low = (a: Float64Array) => (Math.min(...a.subarray(Math.max(0, Math.floor(c.s) - 20), Math.floor(to))) * 3.6).toFixed(0)
        rows.push(`T${c.number}: ghost ${low(at)}, real cars' line ${low(q.v)}, smoothest line ${low(r.v)} km/h`)
      })
    }
    console.info(rows.join('\n'))
  })

  it('without aids a careful driver still gets round, only slower', () => {
    const none: Assists = { traction: 'off', abs: false, stability: false, autoGears: true }
    const r = lap(createCar(t, none), m, plan(m, line, SPEC, 0.8), SPEC, false, true)
    console.info(`no aids ${r.time.toFixed(2)} s, off ${r.off.toFixed(2)} s, hits ${r.hits}, rear slip ${r.maxSlip.toFixed(2)} ${r.why}`)
    expect(r.clean).toBe(true)
    expect(r.hits).toBe(0)
  })

  it('thumb on the stick, full throttle out of every slow corner: no spin', () => {
    const p = plan(m, line, SPEC, 0.9)
    for (const c of t.file.track.corners) {
      const s0 = c.s
      const i0 = Math.floor(s0 / m.step) % m.n
      if (p.v[i0] > 45) continue
      const car = createCar(t)
      car.reset(s0, p.lat[i0], p.v[i0])
      const ctl = idle()
      ctl.throttle = 1
      const way = Math.sign(-p.k[i0])
      let worst = 0
      for (let i = 0; i < 240 * 2; i++) {
        // Full stick, then let go, as a beginner would.
        const thumb = i < 200 ? way * Math.min(1, i / 35) : 0
        ctl.steer = curve(thumb) * lockFor(car.car.v)
        car.step(ctl)
        if (car.car.v > 5) worst = Math.max(worst, Math.abs(Math.atan2(car.car.vLat, car.car.v)))
        // Off the road is another matter.
        if (car.car.wheels.includes('verge')) break
      }
      console.info(`T${c.number}: ${(p.v[i0] * 3.6).toFixed(0)} to ${(car.car.v * 3.6).toFixed(0)} km/h, slide ${(worst * 57.3).toFixed(0)} deg`)
      expect(worst).toBeLessThan(0.3)
    }
  })
})
