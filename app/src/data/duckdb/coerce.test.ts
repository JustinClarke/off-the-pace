import { describe, it, expect } from 'vitest'
import { coerceRow, coerceValue, hugeintToNumber } from './coerce'

describe('DuckDB row coercion', () => {
  it('turns BigInt into number', () => {
    expect(coerceValue(42n)).toBe(42)
  })
  it('turns a HUGEINT (four 32-bit words) into its number, not "8000"', () => {
    expect(coerceValue(new Uint32Array([8, 0, 0, 0]))).toBe(8)
    expect(hugeintToNumber(new Uint32Array([0, 1, 0, 0]))).toBe(2 ** 32)
  })
  it('handles negative HUGEINT (two\'s complement)', () => {
    expect(hugeintToNumber(new Uint32Array([0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff]))).toBe(-1)
    expect(hugeintToNumber(new Uint32Array([0xfffffffb, 0xffffffff, 0xffffffff, 0xffffffff]))).toBe(-5)
  })
  it('leaves other values alone', () => {
    const list = new Uint32Array([1, 2, 3])
    expect(coerceRow({ a: 'x', b: 1.5, c: null, d: list })).toEqual({ a: 'x', b: 1.5, c: null, d: list })
  })
})
