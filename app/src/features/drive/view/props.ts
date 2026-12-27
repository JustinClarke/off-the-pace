// Scaffold stands and street lamps: tube, plank and crowd, all in one mesh. Where the stands go is numbers only.
import * as THREE from 'three'
import { mod } from '../../replay/onboard/math'
import { newPathPoint, sampleArray, samplePath, type TrackModel } from '../../replay/onboard/track'
import { NOISE_GLSL, type DuskUniforms } from './dusk'
import type { Identity } from './identity'
import type { LineModel } from './line'
import type { Clearance } from './plan'
import { planBrakeBoards, planCornerBoards } from './signs'
import type { Block } from './town'

const BAY = 8

/** A bay of stand is a block with its foot at the road. side: which way is back. */
export interface Bay extends Block {
  side: 1 | -1
  seats: string
}

export function planStands(m: TrackModel, id: Identity, clear: Clearance): Bay[] {
  const out: Bay[] = []
  if (id.stands === 'auto') return out
  const p = newPathPoint()
  const q = newPathPoint()
  for (const st of id.stands) {
    const side = st.side === 'L' ? -1 : 1
    const span = mod(st.to - st.from, m.length)
    for (let d = BAY / 2; d <= span - BAY / 2 + 0.1; d += BAY) {
      const s = mod(st.from + d, m.length)
      samplePath(m, s, p)
      let reach = 0
      for (let e = -BAY / 2; e <= BAY / 2; e += 2) {
        samplePath(m, s + e, q)
        const off = -(q.x - p.x) * Math.cos(p.yaw) + (q.z - p.z) * Math.sin(p.yaw)
        reach = Math.max(reach, off * side + sampleArray(m, side < 0 ? m.vergeL : m.vergeR, s + e))
      }
      const lat = side * (reach + st.past)
      const b: Bay = {
        x: p.x - Math.cos(p.yaw) * lat, z: p.z + Math.sin(p.yaw) * lat, yaw: p.yaw - (side * Math.PI) / 2, side,
        wide: BAY - 0.3, deep: st.deep, high: st.high, bottom: p.y - 0.5, base: p.y, tone: 0, kind: 0, awning: 0, seed: (s * 0.013) % 1, where: 'front', s, seats: st.seats,
      }
      // Never over a wall, and not on top of another stretch.
      const clearOf = [-0.5, -0.25, 0, 0.25, 0.5].every((a) => [0, 0.5, 1].every((v) => {
        const lx = a * b.wide
        const lz = v * b.deep
        return clear.room(b.x + lx * Math.cos(b.yaw) + lz * Math.sin(b.yaw), b.z - lx * Math.sin(b.yaw) + lz * Math.cos(b.yaw)) >= 0.5
      }))
      if (clearOf) out.push(b)
    }
  }
  return out
}

/** Where a lamp post stands: x, y, z of its foot and the heading of the road. */
export function planStreetLamps(m: TrackModel, line: LineModel, id: Identity, clear: Clearance): { x: number; y: number; z: number; yaw: number; s: number }[] {
  const l = id.lamps
  const out: { x: number; y: number; z: number; yaw: number; s: number }[] = []
  if (l?.kind !== 'street') return out
  const boards = [...planBrakeBoards(m, line), ...planCornerBoards(m, line)]
  const p = newPathPoint()
  let n = 0
  for (let s = l.every / 2; s < m.length; s += l.every) {
    if ((id.tunnels ?? []).some((t) => s > t.from - 8 && s < t.to + 8)) continue
    if (boards.some((b) => Math.abs(mod(b.s - s + m.length / 2, m.length) - m.length / 2) < 6)) continue
    samplePath(m, s, p)
    const first = n++ % 2 ? 1 : -1
    for (const side of [first, -first]) {
      const lat = side * (sampleArray(m, side < 0 ? m.vergeL : m.vergeR, s) + l.past)
      const x = p.x - Math.cos(p.yaw) * lat
      const z = p.z + Math.sin(p.yaw) * lat
      if (clear.room(x, z) < l.past - 0.3) continue
      out.push({ x, y: p.y, z, yaw: p.yaw, s })
      break
    }
  }
  return out
}

const enum Part { Plain, Seats, Lamp }

/** `light` = the block of GLSL with fogged and daylight in it. */
export function buildProps(u: DuskUniforms, bays: Bay[], lamps: ReturnType<typeof planStreetLamps>, high: number, light: string): THREE.Mesh {
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const uv: number[] = []
  const part: number[] = []
  const colour = new THREE.Color()
  const va = new THREE.Vector3()
  const vb = new THREE.Vector3()
  type V = [number, number, number]
  const quad = (c: V[], hex: string, p = Part.Plain, t: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]]) => {
    va.set(c[1][0] - c[0][0], c[1][1] - c[0][1], c[1][2] - c[0][2])
    vb.set(c[3][0] - c[0][0], c[3][1] - c[0][1], c[3][2] - c[0][2])
    va.cross(vb).normalize()
    colour.set(hex)
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...c[i])
      nor.push(va.x, va.y, va.z)
      col.push(colour.r, colour.g, colour.b)
      uv.push(...t[i])
      part.push(p)
    }
  }
  /** A tube from a to b, as two crossed strips. */
  const tube = (a: V, b: V, w: number, hex: string) => {
    for (const [dx, dz] of [[w, 0], [0, w]]) quad([[a[0] - dx, a[1], a[2] - dz], [a[0] + dx, a[1], a[2] + dz], [b[0] + dx, b[1], b[2] + dz], [b[0] - dx, b[1], b[2] - dz]], hex)
    if (Math.abs(a[1] - b[1]) < 0.01) quad([[a[0], a[1] - w, a[2]], [b[0], b[1] - w, b[2]], [b[0], b[1] + w, b[2]], [a[0], a[1] + w, a[2]]], hex)
  }
  const steel = '#9aa0a4'
  for (const b of bays) {
    const at = (across: number, back: number, up: number): V => {
      const lx = across * b.wide
      const lz = back * b.deep
      return [b.x + lx * Math.cos(b.yaw) + lz * Math.sin(b.yaw), b.base + up, b.z - lx * Math.sin(b.yaw) + lz * Math.cos(b.yaw)]
    }
    const front = 1.4
    const top = b.high
    const slope = Math.hypot(b.deep, top - front)
    // The rake of seats, a front board and the walkway behind the top row.
    quad([at(-0.5, 0, front), at(0.5, 0, front), at(0.5, 0.92, top - 0.3), at(-0.5, 0.92, top - 0.3)], b.seats, Part.Seats, [[0, 0], [b.wide, 0], [b.wide, slope], [0, slope]])
    quad([at(-0.5, 0, 0.6), at(0.5, 0, 0.6), at(0.5, 0, front), at(-0.5, 0, front)], '#c9c6bd')
    quad([at(-0.5, 0.92, top - 0.3), at(0.5, 0.92, top - 0.3), at(0.5, 1, top - 0.3), at(-0.5, 1, top - 0.3)], '#8b8880')
    // Open tube underneath and behind.
    for (const a of [-0.5, 0, 0.5]) {
      for (const v of [0.02, 0.5, 1]) tube(at(a, v, -0.5), at(a, v, front + (top - 0.3 - front) * Math.min(1, v / 0.92)), 0.05, steel)
      tube(at(a, 0.02, 0), at(a, 0.5, front + (top - 0.3 - front) * 0.54), 0.035, steel)
      tube(at(a, 0.5, 0), at(a, 1, top - 0.3), 0.035, steel)
      tube(at(a, 1, top - 0.3), at(a, 1, top + 0.8), 0.04, steel)
    }
    for (const up of [1.2, 2.8, top - 0.4]) tube(at(-0.5, 1, up), at(0.5, 1, up), 0.035, steel)
    tube(at(-0.5, 1, top + 0.8), at(0.5, 1, top + 0.8), 0.04, steel)
  }
  const iron = '#4a3f3a'
  for (const l of lamps) {
    const along: V = [Math.sin(l.yaw), 0, Math.cos(l.yaw)]
    tube([l.x, l.y - 0.5, l.z], [l.x, l.y + high, l.z], 0.09, iron)
    for (const side of [-1, 1]) {
      const end: V = [l.x + along[0] * side * 1.6, l.y + high - 0.1, l.z + along[2] * side * 1.6]
      tube([l.x, l.y + high - 0.1, l.z], end, 0.04, iron)
      tube([end[0], end[1] - 0.55, end[2]], [end[0], end[1] - 0.1, end[2]], 0.17, '#cfd3d0')
      tube([end[0], end[1] - 0.12, end[2]], [end[0], end[1] + 0.06, end[2]], 0.23, iron)
    }
  }
  const g = new THREE.BufferGeometry()
  const set = (name: string, data: number[], n: number) => g.setAttribute(name, new THREE.Float32BufferAttribute(data, n))
  set('position', pos, 3); set('normal', nor, 3); set('aCol', col, 3); set('aU', uv, 2); set('aPart', part, 1)
  g.computeBoundingSphere()
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      attribute vec3 aCol; attribute vec2 aU; attribute float aPart; varying vec3 vCol; varying vec2 vU; varying float vPart; varying vec3 vN; varying float vDist;
      void main() { vCol = aCol; vU = aU; vPart = aPart; vN = normal; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying vec2 vU; varying float vPart; varying vec3 vN; varying float vDist;
      ${light}
      ${NOISE_GLSL}
      void main() {
        vec3 c = vCol;
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        if (vPart > 0.5 && vPart < 1.5) {
          // Rows of seats, half of them taken.
          vec2 q = vec2(vU.x / 0.55, vU.y / 0.75);
          float fw = max(fwidth(q.x), fwidth(q.y));
          vec2 id = floor(q);
          float r = hash(id), row = fract(q.y);
          vec3 shirt = r < 0.14 ? vec3(0.45, 0.05, 0.04) : r < 0.3 ? vec3(0.6, 0.6, 0.58) : r < 0.4 ? vec3(0.6, 0.35, 0.03) : vec3(0.06, 0.08, 0.12);
          float body = step(0.5, hash(id + 31.0)) * smoothstep(0.45, 0.3, length(vec2(fract(q.x) - 0.5, (row - 0.55) * 0.9)));
          vec3 near = mix(c * (0.55 + 0.45 * step(0.3, row)), shirt, body);
          c = mix(near, mix(c * 0.8, vec3(0.22, 0.2, 0.2) * (0.6 + 0.8 * hash(floor(q / 2.0))), 0.4), smoothstep(0.35, 0.9, fw));
          // Gangways.
          c = mix(c, vec3(0.35, 0.34, 0.32), step(abs(fract(vU.x / 8.0) - 0.5), 0.05));
          n = vec3(0.0, 1.0, 0.0);
        }
        gl_FragColor = vec4(fogged(c * (daylight(n) * 0.85 + 0.1), vDist), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.matrixAutoUpdate = false
  return mesh
}
