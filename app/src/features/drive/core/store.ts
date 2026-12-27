// What the browser remembers: settings, driving aids and the player's best laps. Every access is guarded: with storage
// blocked or full the game plays the same and simply forgets.
import { streetOf } from './street'
import { DEFAULT_ASSISTS, type Assists, type CoachLevel, type DriveCamera, type InputSettings } from './types'
import type { PracticeCorner } from './practice'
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

/** The road a lap was driven on: the race, and for a street circuit where its walls stand. */
const roadKey = (raceId: string) => { const s = streetOf(raceId); return s ? `${raceId}~${s.layout}` : raceId }
const lapKey = (kind: 'lap' | 'last' | 'log', raceId: string, a: Assists) => `${kind}:${roadKey(raceId)}:${assistsKey(a)}`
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

/** Full: practice goes first, then the "last laps" of other tracks. A best lap is never thrown away. */
function writeLap(key: string, value: unknown): boolean {
  if (write(key, value)) return true
  for (const kind of ['try:', 'last:']) {
    const spare = keys().filter((k) => k.startsWith(kind) && k !== key)
    spare.forEach(remove)
    if (spare.length && write(key, value)) return true
  }
  return false
}

export interface SavedLap { trace: Trace; sectors: Sectors | null }

/** Every column there, equally long, and reaching the finish. */
function whole(b: LapColumns): boolean {
  if (!isTime(b.timeS) || !isTime(b.hz) || !Array.isArray(b.s) || b.s.length < 8) return false
  const n = b.s.length
  return [b.s, b.lat, b.v, b.throttle, b.brake, b.gear, b.drs].every((c) => Array.isArray(c) && c.length === n && c.every((x) => typeof x === 'number'))
    && (n - 1) / b.hz >= b.timeS - 1e-3
}
const columns = (t: Trace): LapColumns => ({
  hz: t.hz, timeS: t.timeS, s: round(t.s, 3), lat: round(t.lat, 2), v: round(t.v, 2), throttle: round(t.throttle, 2),
  brake: Array.from(t.brake) as (0 | 1)[], gear: Array.from(t.gear), drs: Array.from(t.drs) as (0 | 1)[],
})

function loadLap(kind: 'lap' | 'last', raceId: string, a: Assists, length: number): SavedLap | null {
  const b = read<BestLap>(lapKey(kind, raceId, a))
  if (!b || !whole(b) || Math.abs(b.s[b.s.length - 1] - length) > SAME_LENGTH_M) return null
  return { trace: makeTrace(b, length), sectors: isSectors(b.sectors) ? b.sectors : null }
}

function saveLap(kind: 'lap' | 'last', raceId: string, a: Assists, t: Trace, sectors: Sectors | null): boolean {
  return writeLap(lapKey(kind, raceId, a), { ...columns(t), sectors } satisfies BestLap)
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
/** Numbers only, so it takes little room: practice makes way for it, laps need not. */
const writeLog = (key: string, g: LapLog) => {
  if (write(key, g)) return true
  keys().filter((k) => k.startsWith('try:')).forEach(remove)
  return write(key, g)
}
export const saveLog = (raceId: string, a: Assists, g: LapLog) => writeLog(lapKey('log', raceId, a), g)

/** One corner's best attempt, and the stretch it was driven on. */
interface SavedAttempt extends LapColumns { start: number; length: number; v0: number }
const tryKey = (raceId: string, a: Assists, id: string) => `try:${roadKey(raceId)}:${assistsKey(a)}:${id}`
/** Moved by more than this, metres or m/s, and it is another stretch: the times no longer compare. */
const SAME_STRETCH = 0.5

function readAttempt(raceId: string, a: Assists, c: PracticeCorner): SavedAttempt | null {
  const b = read<SavedAttempt>(tryKey(raceId, a, c.id))
  if (!b || typeof b !== 'object' || !whole(b)) return null
  const same = (x: unknown, y: number) => typeof x === 'number' && Math.abs(x - y) <= SAME_STRETCH
  return same(b.start, c.start) && same(b.length, c.length) && same(b.v0, c.v) && b.s[b.s.length - 1] >= c.length - 1 ? b : null
}

/** null when there is none, it cannot be read, or the corner now starts or ends somewhere else. */
export function loadAttempt(raceId: string, a: Assists, c: PracticeCorner, lapLength: number): Trace | null {
  const b = readAttempt(raceId, a, c)
  return b && makeTrace(b, lapLength)
}
/** When full, other tracks' attempts make way, then this one's. Laps never do. */
export function saveAttempt(raceId: string, a: Assists, c: PracticeCorner, t: Trace): boolean {
  const key = tryKey(raceId, a, c.id)
  const value: SavedAttempt = { ...columns(t), start: c.start, length: c.length, v0: c.v }
  if (write(key, value)) return true
  for (const here of [false, true]) {
    const spare = keys().filter((k) => k.startsWith('try:') && k !== key && k.startsWith(`try:${roadKey(raceId)}:`) === here)
    spare.forEach(remove)
    if (spare.length && write(key, value)) return true
  }
  return false
}
/** Best time at each corner practised, by corner id, for a list of them. */
export function attemptBests(raceId: string, a: Assists, corners: readonly PracticeCorner[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const c of corners) { const b = readAttempt(raceId, a, c); if (b) out.set(c.id, b.timeS) }
  return out
}

/** Best counted time on every track driven, whatever the aids, for the list of tracks. */
export function trackBests(): Map<string, number> {
  const out = new Map<string, number>()
  const note = (k: string, t: unknown) => {
    const road = k.split(':')[1]
    const raceId = road.split('~')[0]
    if (road !== roadKey(raceId)) return false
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

/** Forget every lap and attempt on this track, with any aids and between any walls. */
export function clearTrack(raceId: string) {
  for (const k of keys()) if (['lap', 'last', 'log', 'try'].some((kind) => k.startsWith(`${kind}:${raceId}:`) || k.startsWith(`${kind}:${raceId}~`))) remove(k)
}

/** What to drive against: your best lap, the lap you have just driven, or a real driver's. */
export type ChaseMode = 'best' | 'last' | 'driver'
export interface ChaseChoice { mode: ChaseMode; /** The driver last picked, if any. */ driver: string | null }
export function loadChase(): ChaseChoice {
  const c = read<Partial<ChaseChoice>>('chase')
  return { mode: c?.mode === 'last' || c?.mode === 'driver' ? c.mode : 'best', driver: typeof c?.driver === 'string' && /^[A-Z0-9]{2,4}$/.test(c.driver) ? c.driver : null }
}
export const saveChase = (c: ChaseChoice) => write('chase', c)
