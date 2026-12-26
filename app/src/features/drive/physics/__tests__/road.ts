import type { TrackModel } from '../../../replay/onboard/track'
import type { DriveTrackFile, LoadedTrack } from '../../core/types'

/** A dead straight 10 km road, for measuring the car alone. DRS zone: the first 9 km. */
export function flat(half = 400, slope = 0, verge = 15): LoadedTrack {
  const n = 5000
  const step = 2
  const f = (v: number) => new Float32Array(n).fill(v)
  const model: TrackModel = {
    n, step, length: n * step, ox: 0, oy: 0, oz: 0, turn: 0, pit: null,
    yaw: new Float64Array(n), calmYaw: new Float64Array(n),
    x: f(0), y: Float32Array.from({ length: n }, (_, i) => i * step * slope), z: Float32Array.from({ length: n }, (_, i) => i * step),
    slope: f(slope), k: f(0), halfL: f(half), halfR: f(half), vergeL: f(half + verge), vergeR: f(half + verge),
    kerbL: f(0), kerbR: f(0), bridge: f(0),
  }
  return { model, file: { track: { drsZones: [{ startS: 0, endS: 9000 }] } } as unknown as DriveTrackFile }
}
