// Which parts of the road the sun reaches. Cast once, when the circuit is built: one ray at the sun from 2048 places along the
// lap and 16 across it. The road and walls read it from a texture and the car from the same bytes.
import * as THREE from 'three'
import { clamp, mod } from '../../replay/onboard/math'
import { newPathPoint, samplePath, type TrackModel } from '../../replay/onboard/track'
import { crown, type Plant } from './trees'
import { hides, type Block } from './town'

export const ALONG = 2048
export const ACROSS = 16
/** The corridor the bytes cover, metres either side of the middle. */
export const HALF = 12

export interface Shade {
  data: Uint8Array
  texture: THREE.DataTexture
  length: number
  /** 0 in shade, 1 in sun. */
  at(s: number, lat: number): number
}

export function bakeShade(m: TrackModel, sun: THREE.Vector3, solids: Block[], plants: Plant[] = []): Shade {
  const raw = new Uint8Array(ALONG * ACROSS).fill(255)
  const p = newPathPoint()
  const road = new Float32Array(ALONG * 3)
  const lit = new Float32Array(ALONG * ACROSS * 3)
  for (let r = 0; r < ALONG; r++) {
    samplePath(m, (r * m.length) / ALONG, p)
    road.set([p.x, p.y, p.z], r * 3)
    for (let c = 0; c < ACROSS; c++) {
      const lat = ((c + 0.5) / ACROSS) * 2 * HALF - HALF
      lit.set([p.x - Math.cos(p.yaw) * lat, p.y + 0.2, p.z + Math.sin(p.yaw) * lat], (r * ACROSS + c) * 3)
    }
  }
  const run = Math.hypot(sun.x, sun.z) / sun.y
  const from: [number, number, number] = [0, 0, 0]
  const to: [number, number, number] = [0, 0, 0]
  /** Try every place that a thing at x, z, this wide and with its top at `top`, could shade. */
  const near = (x: number, z: number, wide: number, top: number, hit: () => number) => {
    for (let r = 0; r < ALONG; r++) {
      const high = top - road[r * 3 + 1]
      if (high <= 0.2) continue
      const reach = wide + HALF + high * run
      if (Math.abs(road[r * 3] - x) > reach || Math.abs(road[r * 3 + 2] - z) > reach) continue
      for (let c = 0; c < ACROSS; c++) {
        const i = r * ACROSS + c
        if (!raw[i]) continue
        const k = i * 3
        from[0] = lit[k]; from[1] = lit[k + 1]; from[2] = lit[k + 2]
        const t = (top - from[1]) / sun.y
        if (t <= 0) continue
        to[0] = from[0] + sun.x * t; to[1] = top; to[2] = from[2] + sun.z * t
        raw[i] = Math.min(raw[i], hit())
      }
    }
  }
  for (const b of solids) {
    const x = b.x + Math.sin(b.yaw) * (b.deep / 2)
    const z = b.z + Math.cos(b.yaw) * (b.deep / 2)
    near(x, z, Math.hypot(b.wide, b.deep) / 2, b.bottom + b.high, () => (hides(b, from, to) ? 0 : 255))
  }
  // A crown is one smooth patch, never dapples.
  for (const t of plants) {
    if (!t.near) continue
    const b = crown(t)
    const r = b.wide / 2
    const y = t.y + t.h * 0.82
    near(t.x, t.z, r, y, () => {
      const d = Math.hypot(to[0] - t.x, to[2] - t.z) / r
      return Math.round(255 * clamp((d - 0.6) / 0.5 + 0.25, 0.25, 1))
    })
  }
  // Soften the edges by about a metre.
  const data = new Uint8Array(ALONG * ACROSS)
  for (let r = 0; r < ALONG; r++)
    for (let c = 0; c < ACROSS; c++) {
      let sum = 0
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) sum += raw[((r + dr + ALONG) % ALONG) * ACROSS + clamp(c + dc, 0, ACROSS - 1)] * (dr ? 1 : 2) * (dc ? 1 : 2)
      data[r * ACROSS + c] = Math.round(sum / 16)
    }
  const texture = new THREE.DataTexture(data, ACROSS, ALONG, THREE.RedFormat, THREE.UnsignedByteType)
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.wrapT = THREE.RepeatWrapping
  texture.needsUpdate = true
  const length = m.length
  const at = (s: number, lat: number) => {
    const u = mod(s, length) * (ALONG / length)
    const v = clamp(((lat + HALF) / (2 * HALF)) * ACROSS - 0.5, 0, ACROSS - 1.001)
    const r = Math.floor(u) % ALONG
    const n = (r + 1) % ALONG
    const c = Math.floor(v)
    const fu = u % 1
    const fv = v - c
    const a = data[r * ACROSS + c] * (1 - fv) + data[r * ACROSS + c + 1] * fv
    const b = data[n * ACROSS + c] * (1 - fv) + data[n * ACROSS + c + 1] * fv
    return (a * (1 - fu) + b * fu) / 255
  }
  return { data, texture, length, at }
}

/** Give the walls their place across the road, so that they can read the bytes too. aAt.x of each is its distance along. */
export function addLat(walls: THREE.Mesh, m: TrackModel) {
  const P = walls.geometry.getAttribute('position')
  const at = walls.geometry.getAttribute('aAt')
  if (!at) return
  const p = newPathPoint()
  const lat = new Float32Array(P.count)
  for (let v = 0; v < P.count; v++) {
    samplePath(m, at.getX(v), p)
    lat[v] = -(P.getX(v) - p.x) * Math.cos(p.yaw) + (P.getZ(v) - p.z) * Math.sin(p.yaw)
  }
  walls.geometry.setAttribute('aLat', new THREE.BufferAttribute(lat, 1))
}
