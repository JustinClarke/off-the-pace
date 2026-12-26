import { describe, expect, it } from 'vitest'
import { accent, contrast, fmtClock, fmtGap, fmtLapTime, inkOn, ordinal, surname, tyreInfo } from '../format'

describe('format', () => {
  it('writes times', () => {
    expect(fmtClock(5721.9)).toBe('1:35:21')
    expect(fmtClock(-12)).toBe('−0:00:12')
    expect(fmtLapTime(81.234)).toBe('1:21.234')
    expect(fmtLapTime(59.9996)).toBe('1:00.000')
    expect(fmtLapTime(null)).toBe('no data')
  })
  it('writes gaps, never a made-up zero', () => {
    expect(fmtGap(1.04)).toBe('+1.0')
    expect(fmtGap(null)).toBe('–')
  })
  it('writes ordinals', () => expect([1, 2, 3, 4, 11, 12, 13, 20].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '20th']))
  it('keeps every team colour readable on the stage', () => {
    for (const c of ['#00293f', '#0600ef', '#9b0000', '#ffffff', '#1e41ff', '#e8002d']) {
      expect(contrast(accent(c), '#0a0e13')).toBeGreaterThanOrEqual(4.5)
      expect(contrast(inkOn(accent(c)), accent(c))).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('knows 2018 tyre colours', () => expect(tyreInfo('SOFT', 2018).color).not.toBe(tyreInfo('SOFT', 2019).color))
  it('takes the surname', () => expect(surname('Nyck de Vries')).toBe('de Vries'))
})
