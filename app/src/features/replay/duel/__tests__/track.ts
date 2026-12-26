// A made-up circuit with three corners, for unit tests only. Every braking point, slowest speed and lap time is known exactly.
import { createEngine, type Engine } from '../../core/engine'
import type { LapRow, RaceData } from '../../core/types'

export const LENGTH = 2000
export const HZ = 4
const TOP = 280 / 3.6
const BRAKING = 40
const PULL = 12
export const SECTORS: [number, number] = [700, 1400]
export const CORNERS = [{ number: 1, letter: '', s: 480 }, { number: 2, letter: '', s: 1080 }, { number: 3, letter: '', s: 1680 }]

/** Brakes at `brake` metres, slows to `slow` km/h, back on full throttle at `go` metres. */
export interface Bend { brake: number; slow: number; go: number }
export type Drive = [Bend, Bend, Bend]
export const PLAIN: Drive = [{ brake: 400, slow: 90, go: 500 }, { brake: 1020, slow: 140, go: 1100 }, { brake: 1600, slow: 80, go: 1700 }]
export const change = (i: 0 | 1 | 2, b: Partial<Bend>, from: Drive = PLAIN): Drive => from.map((x, k) => (k === i ? { ...x, ...b } : x)) as Drive

function speedAt(d: Drive, s: number): number {
  return Math.min(TOP, ...d.map((c) => {
    const low = c.slow / 3.6
    if (s <= c.brake) return TOP
    if (s <= c.go) return Math.max(low, Math.sqrt(Math.max(0, TOP * TOP - 2 * BRAKING * (s - c.brake))))
    return Math.sqrt(low * low + 2 * PULL * (s - c.go))
  }))
}
const FINE = 0.5
function clockOf(d: Drive): Float64Array {
  const t = new Float64Array(LENGTH / FINE + 1)
  for (let i = 1; i < t.length; i++) t[i] = t[i - 1] + FINE / speedAt(d, (i - 0.5) * FINE)
  return t
}

export interface Script { code: string; offset: number; laps: Drive[]; color?: string; row?: (lap: number) => Partial<LapRow>; hasTelemetry?: boolean }

/** Runs the scripts and samples them four times a second on one shared clock, the way the real data is. */
export function makeDuel(scripts: Script[], extra: Partial<RaceData> = {}): Engine {
  const T0 = -5
  const runs = scripts.map((x) => {
    const clocks = x.laps.map(clockOf)
    const starts = [x.offset]
    clocks.forEach((c, i) => starts.push(starts[i] + c[c.length - 1]))
    const where = (t: number): { lap: number; s: number } => {
      const lap = Math.max(0, Math.min(x.laps.length - 1, starts.findIndex((_, i) => t < (starts[i + 1] ?? Infinity))))
      const into = t - starts[lap]
      const c = clocks[lap]
      let i = c.findIndex((v) => v > into)
      if (i < 0) return { lap, s: LENGTH }
      if (i === 0) return { lap, s: 0 }
      i--
      return { lap, s: (i + (into - c[i]) / (c[i + 1] - c[i])) * FINE }
    }
    return { x, clocks, starts, where }
  })
  const end = Math.max(...runs.map((r) => r.starts[r.starts.length - 1])) + 5
  const n = Math.ceil((end - T0) * HZ)
  const N = n * scripts.length
  const buf = new ArrayBuffer(N * 9)
  const prog = new Float32Array(buf, 0, N)
  const R = LENGTH / (2 * Math.PI)
  new Int16Array(buf, N * 4, N * 2).fill(-32768)
  const cars = new Map<string, { v: number; th: number; b: boolean }[]>()
  runs.forEach((r, d) => {
    const list: { v: number; th: number; b: boolean }[] = []
    for (let i = 0; i < n; i++) {
      const t = T0 + i / HZ
      const { lap, s } = r.where(t)
      prog[d * n + i] = t < r.x.offset ? 0 : lap + s / LENGTH
      const drive = r.x.laps[lap]
      const v = speedAt(drive, s)
      const c = drive.find((k) => s > k.brake && s <= k.go)
      list.push({ v: v * 3.6, th: c ? 0 : 100, b: c != null && v > c.slow / 3.6 + 0.01 })
    }
    cars.set(r.x.code, list)
  })
  const laps = runs.flatMap(({ x, clocks, starts }) => clocks.map((c, i): LapRow => ({
    d: x.code, lap: i + 1, tStart: starts[i], tEnd: starts[i + 1], timeS: c[c.length - 1], pos: null, gapS: null, lapsDown: 0,
    s1: c[SECTORS[0] / FINE], s2: c[SECTORS[1] / FINE] - c[SECTORS[0] / FINE], s3: c[c.length - 1] - c[SECTORS[1] / FINE],
    compound: 'MEDIUM', tyreAge: 5 + i, pitIn: false, pitOut: false, deleted: false, ...x.row?.(i + 1),
  })))
  const centerline: number[] = []
  for (let i = 0; i < 400; i++) centerline.push(Math.cos((i / 400) * 2 * Math.PI) * R, Math.sin((i / 400) * 2 * Math.PI) * R, 0)
  const race = {
    schema: 1, raceId: '2000_1', season: 2000, round: 1, name: 'Test', circuit: 'Test', country: '', date: '2000-01-01',
    totalLaps: Math.max(...scripts.map((x) => x.laps.length)), tStart: T0, tEnd: end, lightsOutUtc: null,
    drivers: scripts.map((x, i) => ({ code: x.code, number: i, name: `Test ${x.code}`, team: 'T', teamId: 't', color: x.color ?? '#00d2be', grid: i + 1, finish: null, status: '', points: null, retiredT: null, hasTelemetry: x.hasTelemetry ?? true })),
    track: { centerline, lengthM: LENGTH, rotationDeg: 0, corners: CORNERS, pitLane: null, sectorS: SECTORS, drsZones: [] },
    laps, stints: [], pits: [], status: [], messages: [], weather: [], moments: [], journeys: [],
    positions: { file: 'positions.bin', hz: HZ, n, drivers: scripts.map((x) => x.code) }, gaps: [], ...extra,
  } as unknown as RaceData
  const engine = createEngine(race, buf)
  return {
    ...engine,
    carLoaded: () => true,
    car(code, t) {
      const list = cars.get(code)
      if (!list || scripts.find((x) => x.code === code)?.hasTelemetry === false) return null
      const u = Math.max(0, Math.min(list.length - 1.001, (t - T0) * HZ))
      const i = Math.floor(u), f = u - i
      const p = list[i], q = list[i + 1]
      return { t, speed: p.v + (q.v - p.v) * f, throttle: p.th + (q.th - p.th) * f, brake: (f < 0.5 ? p : q).b, rpm: null, gear: null, drs: 0 }
    },
  }
}
