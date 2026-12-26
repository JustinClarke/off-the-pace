import { describe, expect, it } from 'vitest'
import { curve, deadZone, lockFor, slew, steerBy, trigger } from '../steering'

describe('steering maths', () => {
  it('dead zone starts from nothing at its edge and reaches 1', () => {
    expect(deadZone(0.08, 0.08)).toBe(0)
    expect(deadZone(0.081, 0.08)).toBeLessThan(0.002)
    expect(deadZone(-0.97, 0.08)).toBe(-1)
    expect(deadZone(NaN, 0.08)).toBe(0)
  })
  it('curve is odd, rising, and ends at 1', () => {
    for (const s of [0.5, 1, 1.5]) {
      expect(curve(1, s)).toBeCloseTo(1); expect(curve(-0.4, s)).toBeCloseTo(-curve(0.4, s))
      for (let x = 0; x < 1; x += 0.05) expect(curve(x + 0.05, s)).toBeGreaterThan(curve(x, s))
    }
    expect(curve(0.5)).toBeLessThan(0.35)
  })
  it('lock falls with speed and never jumps', () => {
    expect(lockFor(0)).toBe(1)
    expect(lockFor(10)).toBe(1)
    for (let v = 0; v < 100; v++) expect(lockFor(v) - lockFor(v + 1)).toBeGreaterThanOrEqual(0)
    for (let v = 0; v < 100; v++) expect(lockFor(v) - lockFor(v + 1)).toBeLessThan(0.08)
    expect(lockFor(83)).toBeGreaterThan(0.25)
    expect(lockFor(83)).toBeLessThan(0.5)
  })
  it('triggers are dead at both ends', () => {
    expect([trigger(0.03), trigger(0.97)]).toEqual([0, 1])
    expect(trigger(0.5)).toBeCloseTo(0.5)
  })
  it('slew splits time across the centre', () => {
    let a = 1
    for (let i = 0; i < 12; i++) a = slew(a, -1, 0.01, 5, 10)
    expect(slew(1, -1, 0.12, 5, 10)).toBeCloseTo(a, 9)
    expect(a).toBeCloseTo(-0.1, 9)
    expect(slew(0.5, 1, 0, 5, 10)).toBe(0.5)
  })
  it('tapping a key holds half a lock without lurching, and the other key answers at once', () => {
    for (const v of [20, 50, 80]) {
      let a = 0
      let lo = 1
      let hi = 0
      for (let i = 0; i < 180; i++) {
        // Hold until past the middle, then tap: 0.1 s down, 0.1 s up.
        const down = i < 9 || Math.floor(i / 6) % 2 === 0
        a = steerBy(a, 0, down ? 1 : 0, true, 1 / 60, v, 1)
        if (i > 60) { lo = Math.min(lo, a); hi = Math.max(hi, a) }
      }
      expect(hi - lo).toBeLessThan(0.55)
      expect(hi).toBeGreaterThan(0.3)
      expect(steerBy(0.5, 0, -1, true, 0.06, v, 1)).toBeCloseTo(0, 6)
      expect(steerBy(0.5, 0, 0, true, 0.06, v, 1)).toBeGreaterThan(0.25)
    }
  })
})
