// Fan view's CSV rows. Some published columns are NULL where nothing was measured, and a page's own CSV builder
// that calls toFixed on them takes the whole page down. A missing value is written as an empty cell, never as 0.
export function csvRowsFor(
  fan: boolean,
  build: () => Record<string, unknown>[],
  raw: readonly object[],
): Record<string, unknown>[] {
  // Engineer view calls the page's builder exactly as before. Fan view uses the same builder and only falls back to
  // the raw rows when it would throw.
  if (!fan) return build()
  try {
    return build()
  } catch {
    return fanCsvRows(raw)
  }
}

export function fanCsvRows(rows: readonly object[]): Record<string, unknown>[] {
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, v]) => [
    key,
    v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))
      ? ''
      : typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(4) : v,
  ])))
}
