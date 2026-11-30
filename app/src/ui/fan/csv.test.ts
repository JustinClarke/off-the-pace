import { describe, it, expect } from 'vitest'
import { csvRowsFor, fanCsvRows } from './csv'

describe('fanCsvRows', () => {
  it('leaves missing values blank, rounds decimals and keeps text and whole numbers', () => {
    expect(fanCsvRows([{ lap: 3, pace_s: null, mean_s: 87.123456, gap: Number.NaN, driver: 'AAA' }]))
      .toEqual([{ lap: 3, pace_s: '', mean_s: '87.1235', gap: '', driver: 'AAA' }])
  })
})

describe('csvRowsFor', () => {
  const raw = [{ v: null as number | null }]
  const build = () => raw.map((r) => ({ v: (r.v as number).toFixed(2) }))
  it('falls back to the raw rows in Fan view only', () => {
    expect(csvRowsFor(true, build, raw)).toEqual([{ v: '' }])
    expect(() => csvRowsFor(false, build, raw)).toThrow()
  })
  it('keeps the page format when the builder works', () => {
    expect(csvRowsFor(true, () => [{ v: '1.00' }], raw)).toEqual([{ v: '1.00' }])
  })
})

