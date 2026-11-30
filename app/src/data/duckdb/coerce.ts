// Row coercion for DuckDB-Wasm results, shared by the app engine and the Query Lab.
// - INTEGER/BIGINT arrive as JS BigInt.
// - HUGEINT (128-bit; e.g. the type of SUM over integers) arrives as a Uint32Array of four little-endian
//   32-bit words. Rendered as-is, a count of 8 shows as "8000" (the words joined), and arithmetic breaks.
// Both become plain numbers so features need no explicit CAST in SQL.

/** A 128-bit two's-complement integer from four little-endian 32-bit words. */
export function hugeintToNumber(words: Uint32Array): number {
  let n = 0n
  for (let i = 3; i >= 0; i--) n = (n << 32n) | BigInt(words[i])
  if (words[3] & 0x80000000) n -= 1n << 128n
  return Number(n)
}

export function coerceValue(v: unknown): unknown {
  if (typeof v === 'bigint') return Number(v)
  if (v instanceof Uint32Array && v.length === 4) return hugeintToNumber(v)
  return v
}

export function coerceRow(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k in obj) out[k] = coerceValue(obj[k])
  return out
}
