import { afterEach, describe, expect, it, vi } from 'vitest'
import { headlines, reviewLap, zonesOf } from '../review'
import { assistsKey, loadBest, loadSettings, parseAssists, saveBest, saveSettings, DEFAULT_SETTINGS } from '../store'
import { makeTrace, type Trace } from '../trace'
import { DEFAULT_ASSISTS } from '../types'

const L = 2000
const corner = (number: number, s: number) => ({ number, letter: '', s, x: 0, y: 0 })
const track = { lengthM: L, corners: [corner(1, 700), corner(2, 800), corner(3, 1500)] }

/** A lap from speed as a function of place. */
function lap(v: (s: number) => number, brakeAt: number, hz = 20): Trace {
  const c = { hz, timeS: 0, s: [0], lat: [0], v: [v(0)], throttle: [1], brake: [0 as 0 | 1], gear: [5], drs: [0 as 0 | 1] }
  const fine = 50
  let s = 0
  for (let i = 1; ; i++) {
    const s0 = s
    for (let q = 0; q < fine; q++) {
      const step = v(s) / hz / fine
      if (s < L && s + step >= L) c.timeS = (i - 1 + (q + (L - s) / step) / fine) / hz
      s += step
    }
    c.s.push(s); c.lat.push(0); c.v.push(v(s)); c.throttle.push(1); c.gear.push(5); c.drs.push(0)
    c.brake.push(s0 >= brakeAt && s0 < 1500 ? 1 : 0)
    if (s >= L) break
  }
  return makeTrace(c, L)
}
const slowIn3 = (slow: number) => (s: number) => (s > 1400 && s < 1600 ? slow : 60)

describe('review', () => {
  it('joins corners that run together, and the zones cover the lap once', () => {
    const z = zonesOf(track)
    expect(z.map((x) => x.label)).toEqual(['Run to Turn 1', 'Turns 1 and 2', 'Turn 3'])
    expect(z[0].from).toBe(0)
    expect(z[z.length - 1].to).toBe(L)
    for (let i = 1; i < z.length; i++) expect(z[i].from).toBe(z[i - 1].to)
    expect(zonesOf({ lengthM: L, corners: [] })).toHaveLength(3)
  })

  it('finds the corner that cost the time, and the parts add up', () => {
    const me = lap(slowIn3(30), 1330)
    const them = lap(slowIn3(40), 1390)
    const r = reviewLap(me, them, zonesOf(track))
    expect(r.reduce((a, b) => a + b.lostS, 0)).toBeCloseTo(me.timeS - them.timeS, 6)
    const h = headlines(r)
    expect(h.lost!.zone.label).toBe('Turn 3')
    expect(h.lost!.why).toBe('You were 36 km/h slower at the slowest point.')
    expect(h.gained).toBeNull()
    const back = headlines(reviewLap(them, me, zonesOf(track)))
    expect(back.gained!.why).toBe('You were 36 km/h faster at the slowest point.')
  })

  it('names early braking when the corner speed is the same, and stays silent when it is too close', () => {
    const slow = (from: number) => (s: number) => (s > from && s < 1600 ? 40 : 60)
    const r = headlines(reviewLap(lap(slow(1340), 1340), lap(slow(1400), 1400), zonesOf(track)))
    expect(r.lost!.why).toBe('You braked about 60 m earlier.')
    expect(headlines(reviewLap(lap(slow(1400), 1400), lap(slow(1401), 1401), zonesOf(track)))).toEqual({ lost: null, gained: null })
  })
})

describe('storage', () => {
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

  it('keeps a best lap per track and aids', () => {
    const t = lap(slowIn3(30), 1330)
    saveBest('2023_16', DEFAULT_ASSISTS, t, [1, 2, 3])
    const b = loadBest('2023_16', DEFAULT_ASSISTS, L)!
    expect(b.trace.timeS).toBe(t.timeS)
    expect(b.trace.s[20]).toBeCloseTo(t.s[20], 2)
    expect(loadBest('2023_16', { ...DEFAULT_ASSISTS, abs: false }, L)).toBeNull()
    expect(loadBest('2023_16', DEFAULT_ASSISTS, L + 100)).toBeNull()
  })

  it('survives storage that is blocked or holds rubbish', () => {
    localStorage.setItem('otp-drive-v1:settings', '{nope')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked') }, setItem() { throw new Error('full') } })
    expect(saveSettings(DEFAULT_SETTINGS)).toBe(false)
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    vi.unstubAllGlobals()
  })

  it('writes aids to the address and reads them back', () => {
    expect(assistsKey(DEFAULT_ASSISTS)).toBe('tc-high,abs,stability,auto')
    expect(parseAssists(assistsKey(DEFAULT_ASSISTS))).toEqual(DEFAULT_ASSISTS)
    expect(parseAssists('none')).toEqual({ traction: 'off', abs: false, stability: false, autoGears: false })
    expect(parseAssists(null)).toBeNull()
  })
})
