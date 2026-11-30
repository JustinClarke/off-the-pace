// Plain-English number helpers for Fan view. Every fan number goes through one of these so units, signs and
// rounding read the same on every page. Pure functions; no React.

const MINUS = '−'

/** True when a value is a usable finite number. */
export function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/** Absolute seconds: 0.318 -> "0.32s". */
export function fmtSeconds(s: number, dp = 2): string {
  return `${Math.abs(s).toFixed(dp)}s`
}

/** Signed seconds with a true minus sign: -0.318 -> "−0.32s", 0.318 -> "+0.32s", rounding-to-zero -> "0.00s". */
export function fmtSignedSeconds(s: number, dp = 2): string {
  const r = Number(s.toFixed(dp))
  if (r === 0) return `${(0).toFixed(dp)}s`
  return `${r > 0 ? '+' : MINUS}${Math.abs(r).toFixed(dp)}s`
}

/**
 * A time difference in words. `delta` is "this minus reference" in seconds, so negative means faster.
 * Returns "0.32s faster", "0.32s slower" or "level" when it rounds to zero at `dp`.
 * Pass `per` ("a lap", "per race") to append a unit.
 */
export function fasterSlower(delta: number, dp = 2, per?: string): string {
  const r = Number(delta.toFixed(dp))
  if (r === 0) return 'level'
  const word = r < 0 ? 'faster' : 'slower'
  return `${Math.abs(r).toFixed(dp)}s ${per ? `${per} ` : ''}${word}`.replace(/\s+/g, ' ')
}

/** 0.423 -> "42%". Input is a 0..1 share. */
export function fmtPct(share: number, dp = 0): string {
  return `${(share * 100).toFixed(dp)}%`
}

/** 1 -> "1st", 2 -> "2nd", 11 -> "11th", 22 -> "22nd". */
export function ordinal(n: number): string {
  const v = Math.abs(Math.trunc(n)) % 100
  if (v >= 11 && v <= 13) return `${n}th`
  switch (v % 10) {
    case 1: return `${n}st`
    case 2: return `${n}nd`
    case 3: return `${n}rd`
    default: return `${n}th`
  }
}

/** "1 race", "3 races"; pass the plural when it is not word + "s". */
export function plural(n: number, word: string, pluralWord = `${word}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? word : pluralWord}`
}

/** ["A"] -> "A"; ["A","B"] -> "A and B"; ["A","B","C"] -> "A, B and C". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** Thousands separators: 161040 -> "161,040". */
export function fmtCount(n: number): string {
  return Math.round(n).toLocaleString('en-GB')
}

const TEAM_NAMES: Record<string, string> = {
  red_bull: 'Red Bull', rb: 'RB', alphatauri: 'AlphaTauri', toro_rosso: 'Toro Rosso', mclaren: 'McLaren',
  aston_martin: 'Aston Martin', alfa: 'Alfa Romeo', alfa_romeo: 'Alfa Romeo', kick_sauber: 'Kick Sauber', sauber: 'Sauber',
  racing_point: 'Racing Point', force_india: 'Force India', haas: 'Haas', williams: 'Williams', ferrari: 'Ferrari',
  mercedes: 'Mercedes', alpine: 'Alpine', renault: 'Renault',
}

/** "red_bull" -> "Red Bull"; unknown ids are title-cased ("some_team" -> "Some Team"). */
export function teamName(id: string): string {
  const key = id.toLowerCase().trim().replace(/[\s-]+/g, '_')
  return TEAM_NAMES[key] ?? key.split('_').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
}
