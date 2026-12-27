// @vitest-environment node
// Every corner that can be practised on every exported track: is the stretch sane, and can the car be driven from its start?
import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mod } from '../../../replay/onboard/math'
import { createCoach } from '../../coach'
import { createCar, SPEC } from '../../physics'
import { driver, loadTrack, plan as follow } from '../../physics/__tests__/autopilot'
import { FINISHED } from '../lap'
import { AttemptTimer, practiceCorners } from '../practice'
import { zonesOf } from '../review'

const DATA = resolve(__dirname, '../../../../../public/data/drive')
const ids = existsSync(DATA) ? readdirSync(DATA).filter((x) => /^\d/.test(x)) : []

describe.skipIf(!ids.length)('practice on every track', () => {
  it.each(ids)('%s', (id) => {
    const t = loadTrack(id)
    const L = t.model.length
    const { plan } = createCoach(t)
    const corners = practiceCorners(t, plan)
    const zones = zonesOf(t.file.track).filter((z) => z.apexTo > 0)
    expect(corners.map((c) => c.label)).toEqual(t.file.track.corners.length ? zones.map((z) => z.label) : plan.corners.map((c) => c.label))
    expect(new Set(corners.map((c) => c.id)).size).toBe(corners.length)
    const path = follow(t.model, Float64Array.from(plan.lat), SPEC, 0.9)
    const timer = new AttemptTimer(L)
    corners.forEach((c, i) => {
      const from = (s: number) => mod(s - c.start, L)
      const name = `${id} ${c.label}`
      expect(c.start >= 0 && c.start < L, name).toBe(true)
      expect(c.length, name).toBeGreaterThan(250)
      expect(c.length, name).toBeLessThan(Math.min(1300, L))
      expect(from(c.turnIn), name).toBeLessThan(c.length)
      // The review's own mark for the corner is inside, and the next one's turn-in is not before this one's.
      expect(from(corners[(i + 1) % corners.length].turnIn), name).toBeGreaterThan(from(c.turnIn))
      if (t.file.track.corners.length) for (const s of [zones[i].apexFrom, zones[i].apexTo]) expect(from(s), name).toBeLessThan(c.length)

      // A careful driver, on the coach's line, straight from the start state.
      const phys = createCar(t)
      phys.reset(c.start, c.lat, c.v)
      const hands = driver(phys, path, SPEC)
      timer.start(phys.car, c.length)
      let hit = 0
      for (let n = 0; timer.running && n < 60 * 240; n++) {
        if (n % 4 === 0) hands.act()
        phys.step(hands.controls)
        hit = Math.max(hit, phys.car.hit)
        if (timer.step(phys.car) & FINISHED) break
      }
      expect(timer.last, name).toMatchObject({ valid: true })
      expect(hit, name).toBeLessThan(1)
      expect(timer.last!.trace, name).not.toBeNull()
    })
  }, 20000)
})
