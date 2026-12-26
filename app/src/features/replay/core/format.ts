// Numbers, words and colours, written the same way on every replay page.
import type { Compound, RaceMessage, TrackStatus } from './types'

const MINUS = '−'
const pad = (n: number) => String(n).padStart(2, '0')

/** Race clock: 4000 -> "1:06:40", -12 -> "−0:00:12". */
export function fmtClock(t: number): string {
  const s = Math.floor(Math.abs(t))
  const sign = t <= -1 ? MINUS : ''
  return `${sign}${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

/** 81.234 -> "1:21.234" */
export function fmtLapTime(s: number | null | undefined): string {
  if (s == null || !Number.isFinite(s)) return 'no data'
  const ms = Math.round(s * 1000)
  const m = Math.floor(ms / 60000)
  return `${m}:${((ms - m * 60000) / 1000).toFixed(3).padStart(6, '0')}`
}

/** Gap in seconds, one decimal, sign always shown. */
export function fmtGap(s: number | null | undefined, dp = 1): string {
  if (s == null || !Number.isFinite(s)) return '–'
  return `${s < 0 ? MINUS : '+'}${Math.abs(s).toFixed(dp)}`
}

export const fmtLapsDown = (n: number) => `+${n} ${n === 1 ? 'LAP' : 'LAPS'}`

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13
  return `${n}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`
}

export const TYRES: Record<Compound, { letter: string; name: string; color: string }> = {
  HYPERSOFT: { letter: 'H', name: 'Hypersoft', color: '#ff9ac1' },
  ULTRASOFT: { letter: 'U', name: 'Ultrasoft', color: '#b55cff' },
  SUPERSOFT: { letter: 'S', name: 'Supersoft', color: '#ff3b3b' },
  SOFT: { letter: 'S', name: 'Soft', color: '#ff3b3b' },
  MEDIUM: { letter: 'M', name: 'Medium', color: '#ffd23f' },
  HARD: { letter: 'H', name: 'Hard', color: '#f1f1ec' },
  INTERMEDIATE: { letter: 'I', name: 'Intermediate', color: '#43b02a' },
  WET: { letter: 'W', name: 'Wet', color: '#1e8fff' },
}
/** 2018 had seven dry compounds: soft was yellow, medium white, hard ice blue. */
const TYRES_2018: Partial<typeof TYRES> = {
  SOFT: { letter: 'S', name: 'Soft', color: '#ffd23f' },
  MEDIUM: { letter: 'M', name: 'Medium', color: '#f1f1ec' },
  HARD: { letter: 'H', name: 'Hard', color: '#4fb7e8' },
}
export const tyreInfo = (c: Compound, season: number) => (season === 2018 && TYRES_2018[c]) || TYRES[c]

export const STATUS_LABEL: Record<TrackStatus, string> = {
  green: 'Green flag',
  yellow: 'Yellow flag',
  sc: 'Safety car',
  vsc: 'Virtual safety car',
  red: 'Red flag',
}
export const STATUS_GLOSS: Record<TrackStatus, string> = {
  green: 'Racing',
  yellow: 'Danger on part of the track, no passing there',
  sc: 'The field bunches up behind a slower car',
  vsc: 'Everyone slows to a set pace, gaps hold',
  red: 'The race is stopped',
}
export const statusColor = (s: TrackStatus) => (s === 'red' ? 'var(--rp-red)' : s === 'green' ? 'var(--rp-green)' : 'var(--rp-amber)')

export const surname = (name: string) => {
  const parts = name.trim().split(/\s+/)
  return parts.length > 1 ? parts.slice(1).join(' ') : name
}

/** "2019_12" -> "2019", for page titles before race.json lands. */
export const seasonOf = (raceId: string) => raceId.slice(0, 4)

export const messageText = (m: RaceMessage) => m.text.charAt(0) + m.text.slice(1).toLowerCase()

type Rgb = [number, number, number]
export function hexToRgb(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return [138, 151, 163]
  const v = parseInt(m[1], 16)
  return [v >> 16, (v >> 8) & 255, v & 255]
}
const toHex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
export const mix = (a: string, b: string, k: number) => {
  const p = hexToRgb(a)
  const q = hexToRgb(b)
  return toHex([0, 1, 2].map((i) => p[i] + (q[i] - p[i]) * k) as Rgb)
}
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const STAGE = '#0a0e13'
/** The team colour, lifted towards white until it reads as text on the dark stage. Set it as --drv. */
export function accent(teamColor: string): string {
  let c = toHex(hexToRgb(teamColor))
  for (let i = 0; i < 20 && contrast(c, STAGE) < 5; i++) c = mix(c, '#ffffff', 0.08)
  return c
}
/** Ink or white, whichever reads better on a block of this colour. Set it as --drv-ink. */
export const inkOn = (color: string) => (contrast(color, '#05070a') >= contrast(color, '#ffffff') ? '#05070a' : '#ffffff')
