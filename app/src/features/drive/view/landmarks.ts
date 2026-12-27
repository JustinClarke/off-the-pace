// The buildings people know the place by, and the rock and mountain behind them. One merged mesh in one draw, its walls drawn
// by the town's own shader. Where each stands is numbers only; a footprint is a Block like any other, for the planner and tests.
import * as THREE from 'three'
import { newPathPoint, sampleArray, samplePath, type TrackModel } from '../../replay/onboard/track'
import type { DuskUniforms } from './dusk'
import type { Identity, Landmark } from './identity'
import { blockAt, frontMaterial, type Block } from './town'

export interface Solid extends Block {
  look: Landmark
}

export function planLandmarks(m: TrackModel, id: Identity, heightAt: (x: number, z: number) => number): Solid[] {
  const p = newPathPoint()
  return (id.landmarks ?? []).map((l, i) => {
    let x: number, z: number, yaw: number, s = 0, base: number
    const wide = l.wide
    if ('s' in l.at) {
      const side = l.at.side === 'L' ? -1 : 1
      s = l.at.s
      samplePath(m, s, p)
      // Outside the widest the wall is along its length.
      let reach = sampleArray(m, side < 0 ? m.vergeL : m.vergeR, s)
      const q = newPathPoint()
      for (let e = -wide / 2; e <= wide / 2; e += 3) {
        samplePath(m, s + e, q)
        const off = -(q.x - p.x) * Math.cos(p.yaw) + (q.z - p.z) * Math.sin(p.yaw)
        reach = Math.max(reach, off * side + sampleArray(m, side < 0 ? m.vergeL : m.vergeR, s + e))
      }
      const lat = side * (reach + l.at.past)
      x = p.x - Math.cos(p.yaw) * lat
      z = p.z + Math.sin(p.yaw) * lat
      yaw = p.yaw - (side * Math.PI) / 2
      base = p.y
    } else {
      yaw = THREE.MathUtils.degToRad(l.at.heading) - Math.PI / 2
      x = l.at.x - (Math.sin(yaw) * l.deep) / 2
      z = l.at.z - (Math.cos(yaw) * l.deep) / 2
      base = heightAt(l.at.x, l.at.z)
    }
    const b: Solid = { x, z, yaw, wide, high: 0, deep: l.deep, bottom: base, base, tone: 0, kind: l.kind, awning: 0, seed: (i * 0.37 + 0.11) % 1, where: 'front', s, look: l }
    let low = base
    for (const across of [-0.5, 0, 0.5]) for (const back of [0, 0.5, 1]) low = Math.min(low, heightAt(...blockAt(b, across, back)))
    b.bottom = low - 1
    b.high = base + l.high - b.bottom
    return b
  })
}

type V = [number, number, number]

/** `light` = the block of GLSL with fogged and daylight in it. */
export function buildLandmarks(u: DuskUniforms, solids: Solid[], light: string): THREE.Mesh {
  const pos: number[] = []
  const nor: number[] = []
  const face: number[] = []
  const along: number[] = []
  const size: number[] = []
  const tone: number[] = []
  const look: number[] = []
  const colour = new THREE.Color()
  /** A triangle: corners, [metres along the face, above the street] at each, the face's size, and how to draw it. */
  const tri = (c: V[], uv: [number, number][], n: V, f: number, wide: number, high: number, hex: string, kind: number, seed: number) => {
    colour.set(hex).multiplyScalar(0.9)
    for (let i = 0; i < 3; i++) {
      pos.push(...c[i])
      nor.push(...n)
      face.push(f)
      along.push(...uv[i])
      size.push(wide, high)
      tone.push(colour.r, colour.g, colour.b)
      look.push(kind, 0, seed)
    }
  }
  const quad = (c: V[], uv: [number, number][], n: V, f: number, wide: number, high: number, hex: string, kind: number, seed: number) => {
    tri([c[0], c[1], c[2]], [uv[0], uv[1], uv[2]], n, f, wide, high, hex, kind, seed)
    tri([c[0], c[2], c[3]], [uv[0], uv[2], uv[3]], n, f, wide, high, hex, kind, seed)
  }
  /** A wall from a to b (x, z), standing from y0 to y1; the street is at `street`. */
  const wall = (a: number[], b: number[], y0: number, y1: number, street: number, from: number, wide: number, hex: string, kind: number, seed: number, f = 0) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const n: V = [(b[1] - a[1]) / len, 0, -(b[0] - a[0]) / len]
    quad(
      [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]],
      [[from, y0 - street], [from + len, y0 - street], [from + len, y1 - street], [from, y1 - street]],
      n, f, wide, y1 - street, hex, kind, seed,
    )
  }
  /** A many-sided drum, or half a ball on top of one. */
  const round = (x: number, z: number, r: number, sides: number, y0: number, y1: number, street: number, hex: string, kind: number, seed: number) => {
    const at = (i: number, q = r) => [x + Math.sin((i / sides) * Math.PI * 2) * q, z + Math.cos((i / sides) * Math.PI * 2) * q]
    const side = 2 * r * Math.sin(Math.PI / sides)
    for (let i = 0; i < sides; i++) wall(at(i), at(i + 1), y0, y1, street, i * side, sides * side, hex, kind, seed)
    for (let i = 0; i < sides; i++) {
      const a = at(i)
      const b = at(i + 1)
      tri([[a[0], y1, a[1]], [b[0], y1, b[1]], [x, y1, z]], [[0, 0], [1, 0], [0, 1]], [0, 1, 0], 2, 1, 1, '#b9b2a4', kind, seed)
    }
  }
  const dome = (x: number, z: number, r: number, y: number, hex: string) => {
    const at = (i: number, j: number): V => {
      const a = (i / 10) * Math.PI * 2
      const e = (j / 4) * (Math.PI / 2)
      return [x + Math.sin(a) * Math.cos(e) * r, y + Math.sin(e) * r * 1.25, z + Math.cos(a) * Math.cos(e) * r]
    }
    for (let i = 0; i < 10; i++)
      for (let j = 0; j < 4; j++) {
        const a = ((i + 0.5) / 10) * Math.PI * 2
        const e = ((j + 0.5) / 4) * (Math.PI / 2)
        quad([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], [[0, 0], [1, 0], [1, 1], [0, 1]], [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)], 2, 1, 1, hex, 1, 0)
      }
  }
  for (const b of solids) {
    const l = b.look
    const top = b.bottom + b.high
    const P = (across: number, back: number) => blockAt(b, across, back)
    if (l.round) {
      const [x, z] = P(0, 0.5)
      round(x, z, b.wide / 2, 20, b.bottom, top, b.base, l.tone, l.kind, b.seed)
      if (l.roof) round(x, z, b.wide * 0.3, 14, top, top + l.roof.rise, top, l.roof.colour, 5, b.seed)
      continue
    }
    const c = [P(-0.5, 0), P(0.5, 0), P(0.5, 1), P(-0.5, 1)]
    for (let i = 0; i < 4; i++) wall(c[i], c[(i + 1) % 4], b.bottom, top, b.base, 0, i % 2 ? b.deep : b.wide, l.tone, l.kind, b.seed, i % 2)
    const rise = l.roof?.rise ?? 0.8
    const inset = l.roof ? Math.min(0.28, rise / b.deep) : 0.02
    const d = [P(-0.5 + (inset * b.deep) / b.wide, inset), P(0.5 - (inset * b.deep) / b.wide, inset), P(0.5 - (inset * b.deep) / b.wide, 1 - inset), P(-0.5 + (inset * b.deep) / b.wide, 1 - inset)]
    const roof = l.roof?.colour ?? '#b9b2a4'
    for (let i = 0; i < 4; i++) {
      const a = c[i]
      const e = c[(i + 1) % 4]
      const len = Math.hypot(e[0] - a[0], e[1] - a[1])
      const n: V = [((e[1] - a[1]) / len) * 0.7, 0.7, (-(e[0] - a[0]) / len) * 0.7]
      quad([[a[0], top, a[1]], [e[0], top, e[1]], [d[(i + 1) % 4][0], top + rise, d[(i + 1) % 4][1]], [d[i][0], top + rise, d[i][1]]], [[0, 0], [1, 0], [1, 1], [0, 1]], n, 2, 1, 1, roof, 1, 0)
    }
    quad(d.map(([x, z]) => [x, top + rise, z]) as V[], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 1, 0], 2, 1, 1, roof, 1, 0)
    if (l.domes)
      for (const end of [-1, 1]) {
        const [x, z] = P(end * (0.5 - (l.domes.radius + 1) / b.wide), (l.domes.radius + 0.5) / b.deep)
        round(x, z, l.domes.radius, 10, top, top + 7, b.base, l.tone, l.kind, b.seed)
        dome(x, z, l.domes.radius * 1.08, top + 7, l.domes.colour)
      }
    if (l.canopy) {
      const out = -l.canopy / b.deep
      const [p0, p1, p2, p3] = [P(-0.3, 0), P(0.3, 0), P(0.3, out), P(-0.3, out)]
      const y = b.base + 4.4
      quad([[p0[0], y + 0.4, p0[1]], [p1[0], y + 0.4, p1[1]], [p2[0], y, p2[1]], [p3[0], y, p3[1]]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 1, 0], 2, 1, 1, '#9fb9c4', 1, 0)
      quad([[p3[0], y - 0.25, p3[1]], [p2[0], y - 0.25, p2[1]], [p2[0], y, p2[1]], [p3[0], y, p3[1]]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 0, 1], 2, 1, 1, '#4a4038', 1, 0)
    }
  }
  const g = new THREE.BufferGeometry()
  const set = (name: string, data: number[], n: number) => g.setAttribute(name, new THREE.Float32BufferAttribute(data, n))
  set('position', pos, 3); set('normal', nor, 3); set('aFace', face, 1); set('aU', along, 2); set('aSize', size, 2); set('aTone', tone, 3); set('aLook', look, 3)
  g.computeBoundingSphere()
  const mesh = new THREE.Mesh(g, frontMaterial(u, light, '#3d67b0', /* glsl */ `
    attribute float aFace; attribute vec2 aU; attribute vec2 aSize; attribute vec3 aTone; attribute vec3 aLook;
    varying vec2 vU; varying vec3 vN; varying float vDist; varying vec4 vSize; varying vec3 vTone; varying vec3 vLook; varying float vFace;
    void main() {
      vU = aU; vSize = vec4(aSize, 0.0, 0.0); vTone = aTone; vLook = aLook; vFace = aFace; vN = normal;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vDist = length(mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`))
  mesh.matrixAutoUpdate = false
  return mesh
}
