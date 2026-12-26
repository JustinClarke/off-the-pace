import { describe, expect, it } from 'vitest'
import { blend, gridShare, groupOf, type Stand, type View } from '../mapView'

const stand = (code: string, at: number): Stand => ({ code, at, x: 0, y: 0, s: 0, side: 1 })
const view = (scale: number, ox: number): View => ({ scale, ox, oy: 0, cos: 1, sin: 0, w: 100, h: 100, dpr: 1, road: 10 })

describe('the waiting cars', () => {
  const cars = [stand('A', 160), stand('B', 152), stand('C', 144), stand('D', -40), stand('E', -400)]
  const codes = (me: string) => groupOf(cars, me).map((c) => c.code).join('')
  it('zooms to the main group, with your own car unless it is far away', () => {
    expect(codes('B')).toBe('ABC')
    expect(codes('D')).toBe('ABCD')
    expect(codes('E')).toBe('ABC')
  })
  it('copes with nobody there', () => expect(groupOf([], 'A')).toEqual([]))
})

describe('the way out of the grid', () => {
  it('holds until the start, then only ever eases out', () => {
    expect([-30, -5, 0, 8].map((t) => gridShare(t, false))).toEqual([0, 1, 1, 0])
    for (let t = 0, last = 1; t < 7; t += 0.1) {
      const k = gridShare(t, false)
      expect(k).toBeLessThanOrEqual(last)
      last = k
    }
  })
  it('is a cut when motion is reduced', () => expect([-5, 0.5, 1, 3].map((t) => gridShare(t, true))).toEqual([1, 1, 0, 0]))
  it('blends from one view to the other and lands exactly', () => {
    expect(blend(view(4, 0), view(1, 30), 0.5).scale).toBeCloseTo(2)
    expect(blend(view(4, 0), view(1, 30), 1)).toEqual(view(1, 30))
    expect(blend(view(1, 0), view(1, 30), 0.5).ox).toBeCloseTo(15)
  })
})
