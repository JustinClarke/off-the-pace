// A made-up race on a round track, for unit tests only. Constant speeds, so every answer is known by hand.
import type { LapRow, RaceData } from '../types'

export const LENGTH = 1000
export const HZ = 4
const R = LENGTH / (2 * Math.PI)

interface Script { code: string; grid: number; lapS: number; offset: number; retireAt?: number; pit?: [number, number]; laps: number }
/** AAA leads at 50 s a lap. BBB starts 2 s back and laps 1 s slower. CCC is lapped. DDD stops at 60 s. */
export const SCRIPTS: Script[] = [
  { code: 'AAA', grid: 2, lapS: 50, offset: 0, laps: 5 },
  { code: 'BBB', grid: 1, lapS: 51, offset: 2, laps: 5, pit: [110, 115] },
  { code: 'CCC', grid: 3, lapS: 70, offset: 4, laps: 4 },
  { code: 'DDD', grid: 4, lapS: 52, offset: 6, laps: 5, retireAt: 60 },
]
export const T_START = -20
export const T_END = 320

export function makeFixture(): { race: RaceData; positions: ArrayBuffer } {
  const n = (T_END - T_START) * HZ
  const N = SCRIPTS.length * n
  const buf = new ArrayBuffer(N * 9)
  const prog = new Float32Array(buf, 0, N)
  const x = new Int16Array(buf, N * 4, N)
  const y = new Int16Array(buf, N * 6, N)
  const flags = new Uint8Array(buf, N * 8, N)
  SCRIPTS.forEach((s, d) => {
    for (let i = 0; i < n; i++) {
      const t = T_START + i / HZ
      const k = d * n + i
      const p = Math.max(-0.01 * s.grid, (t - s.offset) / s.lapS)
      const gone = s.retireAt != null && t > s.retireAt
      prog[k] = gone ? NaN : p
      const a = p * 2 * Math.PI
      const pit = s.pit != null && t >= s.pit[0] && t <= s.pit[1]
      const r = pit ? R - 15 : R
      x[k] = gone ? -32768 : Math.round(Math.cos(a) * r * 10)
      y[k] = gone ? -32768 : Math.round(Math.sin(a) * r * 10)
      flags[k] = (pit ? 1 : 0) | (t < 0 ? 2 : 0)
    }
  })
  const laps: LapRow[] = SCRIPTS.flatMap((s) =>
    Array.from({ length: s.laps }, (_, i) => ({
      d: s.code, lap: i + 1, tStart: i ? s.offset + i * s.lapS : 0, tEnd: s.offset + (i + 1) * s.lapS, timeS: s.lapS, pos: null, gapS: null, lapsDown: 0,
      s1: null, s2: null, s3: null, compound: i < 2 ? ('MEDIUM' as const) : ('HARD' as const), tyreAge: i < 2 ? i + 1 : i - 1,
      pitIn: false, pitOut: false, deleted: false,
    })).filter((l) => s.retireAt == null || l.tStart < s.retireAt).map((l) => (s.retireAt != null && l.tEnd! > s.retireAt ? { ...l, tEnd: null } : l)))
  const centerline: number[] = []
  for (let i = 0; i < 200; i++) centerline.push(Math.cos((i / 200) * 2 * Math.PI) * R, Math.sin((i / 200) * 2 * Math.PI) * R, 0)
  return {
    positions: buf,
    race: {
      schema: 1, raceId: '2000_1', season: 2000, round: 1, name: 'Test', circuit: 'Round', country: '', date: '2000-01-01',
      totalLaps: 5, scheduledLaps: 5, tStart: T_START, tEnd: T_END, lightsOutUtc: null,
      drivers: SCRIPTS.map((s, i) => ({
        code: s.code, number: i, name: s.code, team: 'T', teamId: 't', color: '#00d2be', grid: s.grid, finish: null, status: '', points: null,
        retiredT: s.retireAt ?? null, hasTelemetry: true,
      })),
      track: { centerline, lengthM: LENGTH, rotationDeg: 0, corners: [], pitLane: null, sectorS: null, drsZones: [] },
      laps, stints: [], pits: [],
      status: [{ t0: 100, t1: 140, status: 'yellow' }, { t0: 110, t1: 130, status: 'sc' }],
      messages: [], weather: [], moments: [], journeys: [],
      positions: { file: 'positions.bin', hz: HZ, n, drivers: SCRIPTS.map((s) => s.code) }, gaps: [],
    },
  }
}
