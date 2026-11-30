import { describe, it, expect } from 'vitest'
import { exportDate } from './exportDate'

describe('exportDate', () => {
  it('formats the manifest export time as a UTC date', () => {
    expect(exportDate('2026-11-08T19:12:33.205445+00:00')).toBe('8 November 2026')
  })

  it('is null when the manifest gives no usable date', () => {
    expect(exportDate(undefined)).toBeNull()
    expect(exportDate('not a date')).toBeNull()
  })
})
