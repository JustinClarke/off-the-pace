import { afterEach, describe, expect, it } from 'vitest'
import { drivePupil } from '../../coach/__tests__/pupil'
import { hasTrack, idle, loadTrack } from '../../physics/__tests__/autopilot'
import { createCar } from '../../physics'
import { LapTimer } from '../lap'
import { DEFAULT_ASSISTS, type CarSim } from '../types'
import { clearTrack, loadLog, saveLog, trackBests, type LapLog } from '../store'
import { streetOf } from '../street'

const MONACO = '2025_8'
const log = (t: number): LapLog => ({ length: 3300, n: 1, firstS: t, fromStart: true, bestS: t, sectors: [null, null, null], times: [t] })
afterEach(() => localStorage.clear())

describe('street circuits', () => {
  it('are only the ones listed', () => {
    expect(streetOf(MONACO)?.wall).toBe(2)
    expect(streetOf('2023_16')).toBeUndefined()
    expect(streetOf('toString')).toBeUndefined()
  })

  it.skipIf(!hasTrack(MONACO))('Monaco has its walls beside the road', () => {
    const { model: m } = loadTrack(MONACO)
    let most = 0
    let least = Infinity
    const wide = Math.round(2120 / m.step)
    expect(m.vergeR[wide] - m.halfR[wide]).toBeCloseTo(8, 0)
    expect(m.vergeL[wide] - m.halfL[wide]).toBeLessThan(2.3)
    for (let i = 0; i < m.n; i++) if (i * m.step < 2055 || i * m.step > 2190) for (const gap of [m.vergeL[i] - m.halfL[i], m.vergeR[i] - m.halfR[i]]) {
      most = Math.max(most, gap)
      least = Math.min(least, gap)
    }
    expect(most).toBeLessThan(2.3)
    expect(least).toBeGreaterThan(0.3)
  })

  it.skipIf(!hasTrack(MONACO))('paving holds the car like road, and never reads as grass', () => {
    const t = loadTrack(MONACO)
    const car = createCar(t)
    const s = 450
    car.reset(s, t.model.halfL[Math.round(s / t.model.step)] + 0.4, 20)
    for (let i = 0; i < 24; i++) car.step(idle())
    expect(car.car.wheels).not.toContain('verge')
  })

  it.skipIf(!hasTrack(MONACO))('all four wheels on the paving is off the track: no free cut at the chicane', () => {
    const t = loadTrack(MONACO)
    const { model: m } = t
    const timer = new LapTimer(m.length, t.file.track.sectorS)
    const car = createCar(t)
    const wheel = (lat: number) => { car.reset(2120, lat, 40); car.step(idle()); return car.car }
    timer.reset(m.length - 5)
    let s = m.length - 5
    // A clean lap to the chicane, then through it on the right.
    const clean = { throttle: 1, brake: 0, gear: 5, drsOpen: 0, v: 40, lat: 0, wheels: ['road', 'road', 'road', 'road'] as CarSim['wheels'] }
    for (; s < m.length + 2115; s += 0.5) timer.step({ ...clean, s: s % m.length })
    expect(timer.valid).toBe(true)
    const cut = wheel(m.halfR[Math.round(2120 / m.step)] + 4)
    expect(cut.wheels).toEqual(['paving', 'paving', 'paving', 'paving'])
    timer.step({ ...clean, s: 2115.5, wheels: cut.wheels })
    expect(timer.valid).toBe(false)
  })

  it.skipIf(!hasTrack(MONACO))('the coach gets a player round Monaco without touching a wall', () => {
    const t = loadTrack(MONACO)
    for (const p of [{}, { arrive: 1.1 }, { off: -1.2 }, { off: 1.2 }, { late: 0.2 }]) {
      const r = drivePupil(t, p)
      expect(r.time).toBeGreaterThan(60)
      expect(r.hits).toBe(0)
      expect(r.offs).toBe(0)
    }
  })

  it('keeps laps from before the walls moved, but does not count them', () => {
    localStorage.setItem('otp-drive-v1:log:2025_8:none', JSON.stringify(log(70)))
    expect(loadLog(MONACO, DEFAULT_ASSISTS, 3300)).toBeNull()
    expect(trackBests().has(MONACO)).toBe(false)
    saveLog(MONACO, DEFAULT_ASSISTS, log(80))
    expect(loadLog(MONACO, DEFAULT_ASSISTS, 3300)?.bestS).toBe(80)
    expect(trackBests().get(MONACO)).toBe(80)
    expect(localStorage.getItem('otp-drive-v1:log:2025_8:none')).not.toBeNull()
    clearTrack(MONACO)
    expect(localStorage.length).toBe(0)
  })
})
