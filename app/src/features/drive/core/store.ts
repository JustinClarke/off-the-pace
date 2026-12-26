// What the browser remembers: settings, driving aids and the player's best laps. Every access is guarded: with storage
// blocked or full the game plays the same and simply forgets.
import { DEFAULT_ASSISTS, type Assists, type CoachLevel, type DriveCamera, type InputSettings } from './types'
import { makeTrace, type LapColumns, type Trace } from './trace'

const PREFIX = 'otp-drive-v1:'

export interface Settings extends InputSettings { volume: number; camera: DriveCamera; /** Racing line painted on the road. */ guide: boolean; coach: CoachLevel; coachSound: boolean }
export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, deadZone: 0.08, rumble: 0.7, volume: 0.6, camera: 'chase', guide: true, coach: 'full', coachSound: true }

export interface BestLap extends LapColumns { sectors: [number, number, number] | null }

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

const between = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && v >= lo && v <= hi ? v : fallback)

export function loadSettings(): Settings {
  const s = read<Partial<Settings>>('settings') ?? {}
  const d = DEFAULT_SETTINGS
  return {
    sensitivity: between(s.sensitivity, 0.5, 1.5, d.sensitivity), deadZone: between(s.deadZone, 0, 0.3, d.deadZone),
    rumble: between(s.rumble, 0, 1, d.rumble), volume: between(s.volume, 0, 1, d.volume), camera: s.camera === 'far' || s.camera === 'onboard' ? s.camera : 'chase', guide: s.guide !== false,
    coach: s.coach === 'off' || s.coach === 'light' ? s.coach : 'full', coachSound: s.coachSound !== false,
  }
}
export const saveSettings = (s: Settings) => write('settings', s)

/** Short text for the address bar and for storage: "tc-high,abs,stability,auto", or "none". */
export function assistsKey(a: Assists): string {
  const on = [a.traction !== 'off' && `tc-${a.traction}`, a.abs && 'abs', a.stability && 'stability', a.autoGears && 'auto', a.brakeHelp && 'brake', a.steerHelp && 'steer'].filter(Boolean)
  return on.length ? on.join(',') : 'none'
}
export function parseAssists(text: string | null): Assists | null {
  if (!text) return null
  const on = text.split(',')
  return {
    traction: on.includes('tc-high') ? 'high' : on.includes('tc-low') ? 'low' : 'off',
    abs: on.includes('abs'), stability: on.includes('stability'), autoGears: on.includes('auto'),
    ...(on.includes('brake') && { brakeHelp: true }),
    ...(on.includes('steer') && { steerHelp: true }),
  }
}
export const loadAssists = (): Assists => parseAssists(read<string>('assists')) ?? DEFAULT_ASSISTS
export const saveAssists = (a: Assists) => write('assists', assistsKey(a))

type Sectors = [number, number, number]
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
const isSectors = (v: unknown): v is Sectors => Array.isArray(v) && v.length === 3 && v.every(isTime)
/** A track exported again may have a slightly different length: beyond this a lap is no longer the same lap. */
const SAME_LENGTH_M = 40

const lapKey = (kind: 'lap' | 'last' | 'log', raceId: string, a: Assists) => `${kind}:${raceId}:${assistsKey(a)}`
const round = (v: ArrayLike<number>, dp: number) => Array.from(v, (x) => Number(x.toFixed(dp)))

/** Everything this game has stored, without its prefix. Empty when storage is blocked. */
function keys(): string[] {
  try {
    const out: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(PREFIX)) out.push(k.slice(PREFIX.length))
    }
    return out
  } catch {
    return []
  }
}
function remove(key: string) {
  try { localStorage.removeItem(PREFIX + key) } catch { /* blocked: there is nothing to remove */ }
}

export interface SavedLap { trace: Trace; sectors: Sectors | null }

function loadLap(kind: 'lap' | 'last', raceId: string, a: Assists, length: number): SavedLap | null {
  const b = read<BestLap>(lapKey(kind, raceId, a))
  if (!b || !isTime(b.timeS) || !isTime(b.hz) || !Array.isArray(b.s) || b.s.length < 8) return null
  const n = b.s.length
  if (![b.s, b.lat, b.v, b.throttle, b.brake, b.gear, b.drs].every((c) => Array.isArray(c) && c.length === n && c.every((x) => typeof x === 'number'))) return null
  if (Math.abs(b.s[n - 1] - length) > SAME_LENGTH_M || (n - 1) / b.hz < b.timeS - 1e-3) return null
  return { trace: makeTrace(b, length), sectors: isSectors(b.sectors) ? b.sectors : null }
}

function saveLap(kind: 'lap' | 'last', raceId: string, a: Assists, t: Trace, sectors: Sectors | null): boolean {
  const lap: BestLap = {
    hz: t.hz, timeS: t.timeS, sectors, s: round(t.s, 3), lat: round(t.lat, 2), v: round(t.v, 2), throttle: round(t.throttle, 2),
    brake: Array.from(t.brake) as (0 | 1)[], gear: Array.from(t.gear), drs: Array.from(t.drs) as (0 | 1)[],
  }
  const key = lapKey(kind, raceId, a)
  if (write(key, lap)) return true
  // Full: "last laps" of other tracks are the first to go. A best lap is never thrown away.
  const spare = keys().filter((k) => k.startsWith('last:') && k !== key)
  spare.forEach(remove)
  return spare.length > 0 && write(key, lap)
}

export const loadBest = (raceId: string, a: Assists, length: number) => loadLap('lap', raceId, a, length)
export const saveBest = (raceId: string, a: Assists, t: Trace, sectors: Sectors | null) => saveLap('lap', raceId, a, t, sectors)
export const loadLast = (raceId: string, a: Assists, length: number) => loadLap('last', raceId, a, length)
export const saveLast = (raceId: string, a: Assists, t: Trace, sectors: Sectors | null) => saveLap('last', raceId, a, t, sectors)

/** Numbers only: what a track and a set of aids have come to so far. Counted laps only. */
export interface LapLog {
  length: number
  /** Counted laps ever. */
  n: number
  firstS: number
  /** False when laps were driven before this log was kept, so firstS is the best of those and not the very first. */
  fromStart: boolean
  bestS: number
  /** Best time ever in each sector, on any lap; null until one is known. */
  sectors: (number | null)[]
  /** The latest counted laps, oldest first. */
  times: number[]
}
export const LOG_LAPS = 20

export function loadLog(raceId: string, a: Assists, length: number): LapLog | null {
  const g = read<Partial<LapLog>>(lapKey('log', raceId, a))
  if (!g || typeof g !== 'object' || !isTime(g.length) || Math.abs(g.length - length) > SAME_LENGTH_M) return null
  const times = Array.isArray(g.times) ? g.times.filter(isTime).slice(-LOG_LAPS) : []
  const sectors = [0, 1, 2].map((i) => { const v = Array.isArray(g.sectors) ? g.sectors[i] : null; return isTime(v) ? v : null })
  if (!times.length || !isTime(g.firstS) || !isTime(g.bestS)) {
    // A sector can be driven before any lap has counted.
    return { length, n: 0, firstS: 0, fromStart: true, bestS: Infinity, sectors, times: [] }
  }
  return {
    length, n: Math.max(times.length, Number.isInteger(g.n) ? g.n! : 0), firstS: g.firstS,
    fromStart: g.fromStart !== false, bestS: Math.min(g.bestS, ...times), sectors, times,
  }
}
export const saveLog = (raceId: string, a: Assists, g: LapLog) => write(lapKey('log', raceId, a), g)

/** Best counted time on every track driven, whatever the aids, for the list of tracks. */
export function trackBests(): Map<string, number> {
  const out = new Map<string, number>()
  const note = (k: string, t: unknown) => {
    const raceId = k.split(':')[1]
    if (isTime(t) && t < (out.get(raceId) ?? Infinity)) out.set(raceId, t)
    return isTime(t)
  }
  const all = keys()
  const logged = new Set<string>()
  for (const k of all) {
    if (!k.startsWith('log:')) continue
    const g = read<Partial<LapLog>>(k)
    if (Array.isArray(g?.times) && g.times.some(isTime) && note(k, g.bestS)) logged.add(k.slice(4))
  }
  // Laps from before there was a log. Whole laps are long to read, so only these are.
  for (const k of all) {
    if (!k.startsWith('lap:') || logged.has(k.slice(4))) continue
    const b = read<BestLap>(k)
    if (Array.isArray(b?.s) && b.s.length >= 8 && typeof b.s[0] === 'number') note(k, b.timeS)
  }
  return out
}

/** Forget every lap on this track, with any aids. */
export function clearTrack(raceId: string) {
  for (const k of keys()) if (['lap', 'last', 'log'].some((kind) => k.startsWith(`${kind}:${raceId}:`))) remove(k)
}

/** What to drive against: your best lap, the lap you have just driven, or a real driver's. */
export type ChaseMode = 'best' | 'last' | 'driver'
export interface ChaseChoice { mode: ChaseMode; /** The driver last picked, if any. */ driver: string | null }
export function loadChase(): ChaseChoice {
  const c = read<Partial<ChaseChoice>>('chase')
  return { mode: c?.mode === 'last' || c?.mode === 'driver' ? c.mode : 'best', driver: typeof c?.driver === 'string' && /^[A-Z0-9]{2,4}$/.test(c.driver) ? c.driver : null }
}
export const saveChase = (c: ChaseChoice) => write('chase', c)
