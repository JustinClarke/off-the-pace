// Everything around the road: falling ground with contour lines, light-topped barriers, boards, masts, gantry, garages, sky.
import * as THREE from 'three'
import type { TrackData } from '../core/types'
import { clamp, mod, smoothstep, wrapAngle } from './math'
import { FOG_GLSL, type SharedUniforms } from './road'
import { APRON, PIT_HALF, newPathPoint, sampleArray, samplePath, type TrackModel } from './track'

const OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`

/**
 * Ground. Each vertex follows the nearby road heights and is held below every stretch of road around it, so a hill can
 * never swallow the track. Contour lines every 4 m make the shape readable in the dark.
 */
export function buildTerrain(m: TrackModel, shared: SharedUniforms): THREE.Mesh {
  let x0 = Infinity
  let x1 = -Infinity
  let z0 = Infinity
  let z1 = -Infinity
  for (let i = 0; i < m.n; i++) {
    x0 = Math.min(x0, m.x[i])
    x1 = Math.max(x1, m.x[i])
    z0 = Math.min(z0, m.z[i])
    z1 = Math.max(z1, m.z[i])
  }
  const margin = 700
  x0 -= margin
  x1 += margin
  z0 -= margin
  z1 += margin
  const cell = Math.max(15, Math.sqrt(((x1 - x0) * (z1 - z0)) / 52000))
  const nx = Math.ceil((x1 - x0) / cell) + 1
  const nz = Math.ceil((z1 - z0) / cell) + 1
  const pts: number[] = []
  const every = Math.max(1, Math.round(9 / m.step))
  for (let i = 0; i < m.n; i += every) pts.push(m.x[i], m.y[i], m.z[i])
  if (m.pit) for (let i = 0; i < m.pit.n; i += 5) pts.push(m.pit.x[i], m.pit.y[i], m.pit.z[i])
  const flat = 20 + cell * 1.5
  const pos = new Float32Array(nx * nz * 3)
  const caps = new Float32Array(nx * nz)
  for (let j = 0, v = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++, v += 3) {
      const x = x0 + i * cell
      const z = z0 + j * cell
      let ws = 0
      let hs = 0
      let cap = Infinity
      let dmin = Infinity
      for (let p = 0; p < pts.length; p += 3) {
        const d2 = (pts[p] - x) ** 2 + (pts[p + 2] - z) ** 2
        const w = 1 / (d2 + 2500) ** 1.5
        ws += w
        hs += w * pts[p + 1]
        if (d2 < 160000) {
          const d = Math.sqrt(d2)
          if (d < dmin) dmin = d
          cap = Math.min(cap, pts[p + 1] - 1 + Math.max(0, d - flat) * 0.45)
        }
      }
      const away = Math.min(400, dmin)
      // Gentle rolling, growing away from the road. Drawn, not measured.
      const roll = (Math.sin(x * 0.011 + z * 0.004) + Math.sin(z * 0.013 - x * 0.006)) * 5 * smoothstep(60, 320, away)
      const h = hs / ws - 1 - 7 * smoothstep(30, 260, away) + roll
      pos[v] = x
      pos[v + 1] = Math.min(h, cap)
      caps[v / 3] = cap
      pos[v + 2] = z
    }
  }
  // Round off the creases, still never above the road.
  for (let pass = 0; pass < 4; pass++) {
    const y = Float32Array.from(caps, (_, i) => pos[i * 3 + 1])
    for (let j = 1; j < nz - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const a = j * nx + i
        const s = (y[a] * 4 + (y[a - 1] + y[a + 1] + y[a - nx] + y[a + nx]) * 2 + y[a - nx - 1] + y[a - nx + 1] + y[a + nx - 1] + y[a + nx + 1]) / 16
        pos[a * 3 + 1] = Math.min(s, caps[a])
      }
  }
  const index = new Uint32Array((nx - 1) * (nz - 1) * 6)
  let q = 0
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i
      index.set([a, a + nx, a + 1, a + 1, a + nx, a + nx + 1], q)
      q += 6
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(new THREE.BufferAttribute(index, 1))
  g.computeVertexNormals()
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying float vDist;
      void main() { vP = position; vN = normal; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying float vDist;
      ${FOG_GLSL}
      void main() {
        vec3 n = normalize(vN);
        vec3 c = vec3(0.0052, 0.0078, 0.0088) * (0.55 + 1.5 * clamp(dot(n, normalize(vec3(0.5, 0.6, -0.4))), 0.0, 1.0));
        float h = vP.y / 4.0;
        float w = max(fwidth(h), 1e-4);
        float l = abs(fract(h - 0.5) - 0.5);
        float line = (1.0 - smoothstep(0.0, w * 1.3, l)) * (1.0 - smoothstep(0.2, 0.55, w));
        c += vec3(0.022, 0.034, 0.042) * line * exp(-vDist / 1100.0);
        gl_FragColor = vec4(fogged(c, vDist), 1.0);
        ${OUT}
      }`,
  })
  const mesh = new THREE.Mesh(g, mat)
  mesh.matrixAutoUpdate = false
  return mesh
}

/** Low walls either side with a strip of light on top. The strip shows the track status: pale, amber, or red. */
export function buildBarriers(m: TrackModel, shared: SharedUniforms): THREE.Mesh {
  const pos: number[] = []
  const at: number[] = []
  const index: number[] = []
  for (const side of [-1, 1]) {
    const verge = side < 0 ? m.vergeL : m.vergeR
    const half = side < 0 ? m.halfL : m.halfR
    let prev = -1
    for (let r = 0; r <= m.n; r++) {
      const i = r % m.n
      if (verge[i] - half[i] < 1.3) {
        prev = -1
        continue
      }
      const lat = side * (verge[i] - 0.25)
      const x = m.x[i] - Math.cos(m.yaw[i]) * lat
      const z = m.z[i] + Math.sin(m.yaw[i]) * lat
      // Outside of a corner: chevrons point the way round.
      const turn = side * m.k[i] > 0 ? smoothstep(1 / 260, 1 / 110, Math.abs(m.k[i])) * -side : 0
      const v = pos.length / 3
      const tall = 1 + Math.abs(turn) * 0.5
      pos.push(x, m.y[i] - 0.6, z, x, m.y[i] + tall, z)
      at.push(r * m.step, -0.6 / tall, turn, r * m.step, 1, turn)
      if (prev >= 0) index.push(prev, prev + 1, v, prev + 1, v + 1, v)
      prev = v
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 3))
  g.setIndex(index)
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute vec3 aAt; varying vec3 vAt; varying float vDist;
      void main() { vAt = aAt; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vAt; varying float vDist; uniform vec3 uStatus;
      ${FOG_GLSL}
      void main() {
        float s = vAt.x, h = vAt.y, fs = max(fwidth(s), 1e-4), fh = max(fwidth(h), 1e-4);
        vec3 c = vec3(0.011, 0.014, 0.018) * (0.7 + 0.6 * clamp(h, 0.0, 1.0));
        float post = 1.0 - smoothstep(0.0, 0.12 + fs, abs(fract(s / 4.0) - 0.5) * 4.0);
        c += vec3(0.012, 0.015, 0.018) * post * (1.0 - smoothstep(0.6, 2.5, fs));
        float amt = smoothstep(0.35, 0.8, abs(vAt.z));
        float p = fract(s / 3.0 + sign(vAt.z) * sign(uFogK) * abs(h - 0.5) * 0.55);
        float chev = smoothstep(0.0, 0.06 + fs / 3.0, p) - smoothstep(0.42, 0.48 + fs / 3.0, p);
        chev = mix(chev, 0.42, smoothstep(0.3, 1.0, fs / 3.0));
        c = mix(c, mix(vec3(0.018), vec3(0.30, 0.33, 0.36), chev), amt * step(0.08, h) * step(h, 0.86));
        float top = smoothstep(0.9 - fh, 0.9, h);
        c = mix(c, uStatus, top);
        gl_FragColor = vec4(fogged(c, vDist * 0.8), 1.0);
        ${OUT}
      }`,
  })
  const mesh = new THREE.Mesh(g, mat)
  mesh.matrixAutoUpdate = false
  return mesh
}

/** Floodlight masts along both sides: thin poles, with their lamps added to the glow layer by the caller. */
export function mastSpots(m: TrackModel): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = []
  let side = 1
  for (let s = 40; s < m.length - 30; s += 92) {
    side = -side
    const i = Math.floor(s / m.step) % m.n
    const verge = side < 0 ? m.vergeL : m.vergeR
    if (verge[i] < 11 || m.bridge[i] > 0) continue
    const lat = side * (verge[i] + 4)
    const x = m.x[i] - Math.cos(m.yaw[i]) * lat
    const z = m.z[i] + Math.sin(m.yaw[i]) * lat
    let clear = true
    for (let j = 0; j < m.n && clear; j += 3) if (Math.hypot(m.x[j] - x, m.z[j] - z) < 11) clear = false
    if (m.pit) for (let j = 0; j < m.pit.n && clear; j += 3) if (Math.hypot(m.pit.x[j] - x, m.pit.z[j] - z) < 22) clear = false
    if (clear) out.push({ x, y: m.y[i] - 2, z })
  }
  return out
}

export const MAST_H = 17

export function buildMasts(spots: { x: number; y: number; z: number }[]): THREE.InstancedMesh {
  const g = new THREE.CylinderGeometry(0.11, 0.2, MAST_H, 5)
  g.translate(0, MAST_H / 2, 0)
  const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x1b222b }), Math.max(1, spots.length))
  const mat = new THREE.Matrix4()
  spots.forEach((p, i) => mesh.setMatrixAt(i, mat.makeTranslation(p.x, p.y, p.z)))
  mesh.count = spots.length
  mesh.computeBoundingSphere()
  return mesh
}

// --- Boards -----------------------------------------------------------------------------------------------------

const CELL = 128
const ATLAS = 8

interface Board { text: string; s: number; side: number; big: boolean }

/** The tightest curvature around a corner's marker, which often sits a little before the bend itself. */
function bendAt(m: TrackModel, s: number): number {
  let k = 0
  for (let d = -30; d <= 60; d += 6) {
    const q = sampleArray(m, m.k, s + d)
    if (Math.abs(q) > Math.abs(k)) k = q
  }
  return k
}

/** Corner numbers on the outside of each corner, and 150 / 100 / 50 before corners that follow a straight. */
function planBoards(m: TrackModel, t: TrackData): Board[] {
  const out: Board[] = []
  const seen = new Set<string>()
  for (const c of t.corners) {
    const text = `${c.number}${c.letter}`
    if (seen.has(text)) continue
    seen.add(text)
    const k = bendAt(m, c.s)
    const outside = k > 0 ? 1 : -1
    out.push({ text, s: c.s - 8, side: outside, big: true })
    let straight = true
    for (let d = 50; d <= 320; d += 15) if (Math.abs(sampleArray(m, m.k, c.s - d)) > 1 / 420) straight = false
    if (straight && Math.abs(k) > 1 / 160) for (const d of [150, 100, 50]) out.push({ text: String(d), s: c.s - d, side: outside, big: false })
  }
  return out
}

export class Boards {
  readonly mesh: THREE.Mesh
  private readonly tex: THREE.CanvasTexture
  private readonly texts: string[]
  private readonly canvas = document.createElement('canvas')

  constructor(m: TrackModel, t: TrackData, shared: SharedUniforms) {
    const boards = planBoards(m, t)
    this.texts = [...new Set(boards.map((b) => b.text))].slice(0, ATLAS * ATLAS)
    this.canvas.width = this.canvas.height = CELL * ATLAS
    this.draw()
    this.tex = new THREE.CanvasTexture(this.canvas)
    this.tex.colorSpace = THREE.SRGBColorSpace
    this.tex.anisotropy = 4
    const pos: number[] = []
    const uv: number[] = []
    const index: number[] = []
    const p = newPathPoint()
    const quad = (c: number[][], u: number[][]) => {
      const v = pos.length / 3
      for (let i = 0; i < 4; i++) {
        pos.push(...c[i])
        uv.push(...u[i])
      }
      index.push(v, v + 1, v + 2, v, v + 2, v + 3)
    }
    for (const b of boards) {
      const cell = this.texts.indexOf(b.text)
      if (cell < 0) continue
      samplePath(m, b.s, p)
      const verge = sampleArray(m, b.side < 0 ? m.vergeL : m.vergeR, b.s)
      const lat = b.side * (b.big ? verge + 1.4 : Math.max(sampleArray(m, b.side < 0 ? m.halfL : m.halfR, b.s) + 2.6, verge - 2.2))
      const cx = p.x - Math.cos(p.yaw) * lat
      const cz = p.z + Math.sin(p.yaw) * lat
      // Face the oncoming cars, turned a little towards the road.
      const seen = samplePath(m, b.s - 70, newPathPoint()).yaw
      const yaw = seen + wrapAngle(p.yaw - seen) * 0.35 + b.side * 0.12
      const rx = -Math.cos(yaw)
      const rz = Math.sin(yaw)
      const w = b.big ? 1.35 : 0.75
      const y0 = p.y + (b.big ? 1.9 : 0.75)
      const y1 = y0 + w * 2
      const u0 = (cell % ATLAS) / ATLAS
      const v1 = 1 - Math.floor(cell / ATLAS) / ATLAS
      const d = 1 / ATLAS
      quad(
        [[cx - rx * w, y0, cz - rz * w], [cx + rx * w, y0, cz + rz * w], [cx + rx * w, y1, cz + rz * w], [cx - rx * w, y1, cz - rz * w]],
        [[u0, v1 - d], [u0 + d, v1 - d], [u0 + d, v1], [u0, v1]],
      )
      // Posts take their colour from the dark edge of the cell.
      const e = 0.004
      for (const o of [-0.7, 0.7]) {
        const ax = cx + rx * w * o
        const az = cz + rz * w * o
        quad(
          [[ax - rx * 0.05, p.y - 1.2, az - rz * 0.05], [ax + rx * 0.05, p.y - 1.2, az + rz * 0.05], [ax + rx * 0.05, y0, az + rz * 0.05], [ax - rx * 0.05, y0, az - rz * 0.05]],
          [[u0 + e, v1 - e], [u0 + e, v1 - e], [u0 + e, v1 - e], [u0 + e, v1 - e]],
        )
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(index)
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...shared, uMap: { value: this.tex } },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying float vDist;
        void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying float vDist; uniform sampler2D uMap;
        ${FOG_GLSL}
        void main() { gl_FragColor = vec4(fogged(texture2D(uMap, vUv).rgb * (gl_FrontFacing ? 0.85 : 0.04), vDist * 0.7), 1.0); ${OUT} }`,
    }))
    this.mesh.matrixAutoUpdate = false
  }

  private draw() {
    const g = this.canvas.getContext('2d')
    if (!g) return
    g.fillStyle = '#0c1117'
    g.fillRect(0, 0, this.canvas.width, this.canvas.height)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    this.texts.forEach((t, i) => {
      const x = (i % ATLAS) * CELL
      const y = Math.floor(i / ATLAS) * CELL
      const brake = t === '150' || t === '100' || t === '50'
      g.fillStyle = brake ? '#dfe5ea' : '#0c1117'
      g.fillRect(x + 5, y + 5, CELL - 10, CELL - 10)
      if (!brake) {
        g.strokeStyle = '#dfe5ea'
        g.lineWidth = 5
        g.strokeRect(x + 9, y + 9, CELL - 18, CELL - 18)
      }
      g.fillStyle = brake ? '#0c1117' : '#ffffff'
      g.font = `800 ${t.length > 2 ? 66 : 92}px "Saira Condensed", "Arial Narrow", sans-serif`
      g.fillText(t, x + CELL / 2, y + CELL / 2 + 5, CELL - 26)
    })
  }

  /** Call when the web font has arrived. */
  redraw() {
    this.draw()
    this.tex.needsUpdate = true
  }

  dispose() {
    this.tex.dispose()
  }
}

// --- Start gantry, grid boxes, garages ----------------------------------------------------------------------------

export interface Gantry {
  group: THREE.Group
  /** World positions of the five lamps, left to right. */
  lamps: THREE.Vector3[]
}

/** `s` = just ahead of the front row: the start line is not always the finish line. */
export function buildGantry(m: TrackModel, s: number): Gantry {
  const group = new THREE.Group()
  const p = samplePath(m, s, newPathPoint())
  const vl = Math.min(11, sampleArray(m, m.vergeL, s) - 0.6)
  const vr = Math.min(11, sampleArray(m, m.vergeR, s) - 0.6)
  const dark = new THREE.MeshBasicMaterial({ color: 0x141b23 })
  const trim = new THREE.MeshBasicMaterial({ color: 0x8b98a5 })
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    b.position.set(x, y, z)
    group.add(b)
  }
  const span = vl + vr
  const mid = (vl - vr) / 2 // local +x is the car's left
  box(0.5, 7.4, 0.5, vl, 3.3, 0, dark)
  box(0.5, 7.4, 0.5, -vr, 3.3, 0, dark)
  box(span + 0.5, 1.15, 0.8, mid, 7, 0, dark)
  box(span + 0.5, 0.07, 0.84, mid, 6.42, 0, trim)
  box(span + 0.5, 0.07, 0.84, mid, 7.58, 0, trim)
  box(5.4, 1.25, 0.5, 0, 5.7, 0, dark)
  group.position.set(p.x, p.y, p.z)
  group.rotation.y = p.yaw
  group.updateMatrixWorld(true)
  const lamps = [2, 1, 0, -1, -2].map((x) => new THREE.Vector3(x, 5.7, -0.32).applyMatrix4(group.matrixWorld))
  return { group, lamps }
}

/** A painted bracket in front of each car that is on the grid. */
export function buildGridBoxes(m: TrackModel, spots: { dist: number; lat: number }[]): THREE.Mesh {
  const pos: number[] = []
  const index: number[] = []
  const p = newPathPoint()
  const rect = (s: number, lat: number, l: number, w: number) => {
    const v = pos.length / 3
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      samplePath(m, s + (b * l) / 2, p)
      const q = lat + (a * w) / 2
      pos.push(p.x - Math.cos(p.yaw) * q, p.y + 0.02, p.z + Math.sin(p.yaw) * q)
    }
    index.push(v, v + 1, v + 2, v, v + 2, v + 3)
  }
  for (const c of spots) {
    const nose = c.dist + 3.3
    rect(nose, c.lat, 0.16, 2.7)
    rect(nose - 0.7, c.lat - 1.27, 1.4, 0.16)
    rect(nose - 0.7, c.lat + 1.27, 1.4, 0.16)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xa9b3bd, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))
  mesh.matrixAutoUpdate = false
  return mesh
}

/** One long wall of lit garages beside the straight part of the pit lane. */
export function buildGarages(m: TrackModel, shared: SharedUniforms): THREE.Mesh | null {
  const p = m.pit
  if (!p) return null
  let a = Math.floor(p.n * 0.16)
  let b = Math.floor(p.n * 0.84)
  // Only where the lane runs clear of the track and is close to straight.
  const ok = (i: number) => Math.abs(p.lat[i]) > 9 && Math.abs(p.yaw[Math.min(p.n - 1, i + 4)] - p.yaw[Math.max(0, i - 4)]) < 0.09
  while (a < b && !ok(a)) a++
  while (b > a && !ok(b)) b--
  if ((b - a) * p.step < 40) return null
  const pos: number[] = []
  const at: number[] = []
  const index: number[] = []
  const near = p.side * (PIT_HALF + APRON - 0.1)
  const far = p.side * (PIT_HALF + 15)
  for (let i = a; i <= b; i++) {
    const rx = -Math.cos(p.yaw[i])
    const rz = Math.sin(p.yaw[i])
    const s = (i - a) * p.step
    const y = p.y[i]
    const v = pos.length / 3
    for (const [lat, h] of [[near, -1], [near, 6], [far, 6], [far, -5]] as const) {
      pos.push(p.x[i] + rx * lat, y + h, p.z[i] + rz * lat)
      at.push(s, h, lat === near ? 0 : 1)
    }
    if (i > a) for (const c of [0, 1, 2]) index.push(v - 4 + c, v - 3 + c, v + c, v - 3 + c, v + 1 + c, v + c)
  }
  for (const v of [0, pos.length / 3 - 4]) index.push(v, v + 1, v + 2, v, v + 2, v + 3)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 3))
  g.setIndex(index)
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute vec3 aAt; varying vec3 vAt; varying float vDist;
      void main() { vAt = aAt; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vAt; varying float vDist;
      ${FOG_GLSL}
      void main() {
        float fs = max(fwidth(vAt.x), 1e-4), fh = max(fwidth(vAt.y), 1e-4);
        vec3 c = vec3(0.014, 0.018, 0.023);
        float u = abs(fract(vAt.x / 6.5) - 0.5) * 6.5;
        float door = (1.0 - smoothstep(2.7 - fs * 0.5, 2.7 + fs * 0.5, u)) * smoothstep(0.0, fh, vAt.y) * (1.0 - smoothstep(3.0 - fh, 3.0, vAt.y));
        door = mix(door, 0.8 * step(0.0, vAt.y) * step(vAt.y, 3.0), smoothstep(1.5, 5.0, fs));
        // Lit from tubes under the ceiling, with a dark workbench line at the back.
        vec3 inside = vec3(0.075, 0.08, 0.085) * (0.25 + 0.3 * vAt.y) + vec3(0.35, 0.37, 0.38) * smoothstep(2.62, 2.7, vAt.y) * step(vAt.y, 2.86) * step(u, 2.2);
        inside *= 0.55 + 0.45 * smoothstep(1.05 - fh, 1.05 + fh, vAt.y);
        c = mix(c, inside, door * step(vAt.z, 0.02));
        float strip = smoothstep(4.0 - fh, 4.0, vAt.y) * (1.0 - smoothstep(4.18, 4.18 + fh, vAt.y)) * step(vAt.z, 0.02);
        c = mix(c, vec3(0.2, 0.22, 0.24), strip);
        gl_FragColor = vec4(fogged(c, vDist), 1.0);
        ${OUT}
      }`,
  }))
  mesh.matrixAutoUpdate = false
  return mesh
}

/** A stand opposite the garages, dark but for scattered lights in the crowd. Drawn, like the garages: every circuit has one here. */
export function buildStand(m: TrackModel, shared: SharedUniforms, mid: number): THREE.Mesh | null {
  const side = m.pit ? -m.pit.side : 1
  const verge = side < 0 ? m.vergeL : m.vergeR
  const pos: number[] = []
  const at: number[] = []
  const index: number[] = []
  const p = newPathPoint()
  const steps: [number, number, number][] = [[6, -3, 0], [6, 1.6, 0], [22, 11, 1], [22, 14.5, 2], [17, 15.2, 3], [24, 15.2, 3], [24, -6, 4]]
  let prev = -1
  let count = 0
  for (let s = mid - 130; s <= mid + 110; s += 4) {
    samplePath(m, s, p)
    let clear = sampleArray(m, verge, s) > 13 && Math.abs(p.k) < 1 / 900
    const base = side * sampleArray(m, verge, s)
    const at0 = base + side * 14
    const cx = p.x - Math.cos(p.yaw) * at0
    const cz = p.z + Math.sin(p.yaw) * at0
    for (let j = 0; j < m.n && clear; j += 4) if (Math.hypot(m.x[j] - cx, m.z[j] - cz) < 26) clear = false
    if (!clear) {
      prev = -1
      continue
    }
    const v = pos.length / 3
    for (const [o, h, k] of steps) {
      const lat = base + side * o
      pos.push(p.x - Math.cos(p.yaw) * lat, p.y + h, p.z + Math.sin(p.yaw) * lat)
      at.push(s, h, k)
    }
    if (prev >= 0) {
      for (let c = 0; c < steps.length - 1; c++) index.push(prev + c, prev + c + 1, v + c, prev + c + 1, v + c + 1, v + c)
      count++
    }
    prev = v
  }
  if (count < 8) return null
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 3))
  g.setIndex(index)
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute vec3 aAt; varying vec3 vAt; varying float vDist;
      void main() { vAt = aAt; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vAt; varying float vDist;
      ${FOG_GLSL}
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main() {
        vec3 c = vec3(0.010, 0.013, 0.017);
        float seats = step(0.001, vAt.z) * step(vAt.z, 0.999);
        vec2 q = vec2(vAt.x / 0.9, vAt.y / 0.52);
        float r = hash(floor(q));
        float fw = max(fwidth(q.x), fwidth(q.y));
        vec2 o = fract(q) - 0.5;
        float dotty = smoothstep(0.34, 0.12, length(o));
        float crowd = mix(dotty * (0.25 + r), 0.2, smoothstep(0.35, 1.0, fw));
        c += vec3(0.030, 0.034, 0.040) * crowd * seats;
        c += vec3(0.55, 0.58, 0.62) * step(0.985, r) * mix(dotty, 0.12, smoothstep(0.4, 1.2, fw)) * seats;
        c = mix(c, vec3(0.16, 0.18, 0.20), smoothstep(14.4, 14.6, vAt.y) * step(vAt.z, 2.9) * step(1.9, vAt.z));
        gl_FragColor = vec4(fogged(c, vDist), 1.0);
        ${OUT}
      }`,
  }))
  mesh.matrixAutoUpdate = false
  return mesh
}

/** Night sky: near black, a band of glow at the horizon so its lean can be read, a few stars. Moves with the camera. */
export function buildSky(shared: SharedUniforms): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: { ...shared },
      vertexShader: /* glsl */ `
        varying vec3 vD;
        void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform vec3 uFog; uniform vec3 uAccent;
        float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main() {
          vec3 d = normalize(vD);
          float h = max(d.y, 0.0);
          vec3 c = mix(vec3(0.0012, 0.0018, 0.0028), uFog, exp(-h * 5.0));
          c += (uFog * 1.9 + uAccent * 0.012) * exp(-h * 26.0);
          vec3 cell = floor(d * 170.0);
          float r = hash(cell);
          vec3 o = fract(d * 170.0) - 0.5;
          c += vec3(0.30, 0.33, 0.38) * step(0.9965, r) * smoothstep(0.35, 0.0, length(o)) * smoothstep(0.1, 0.4, h);
          c += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 700.0; // hides banding
          gl_FragColor = vec4(c, 1.0);
          ${OUT}
        }`,
    }),
  )
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  return mesh
}

/** Falling rain in a box that travels with the camera. All the movement is in the shader. */
export class Rain {
  readonly lines: THREE.LineSegments
  readonly uniforms = { uFall: { value: 0 }, uMove: { value: new THREE.Vector3() }, uAmount: { value: 0 } }
  constructor() {
    const n = 1100
    const seed = new Float32Array(n * 6)
    const end = new Float32Array(n * 2)
    // A fixed low-discrepancy scatter: the same rain every time.
    for (let i = 0; i < n; i++)
      for (const e of [0, 1]) {
        const v = i * 2 + e
        seed[v * 3] = (i * 0.8191725) % 1
        seed[v * 3 + 1] = (i * 0.6710436) % 1
        seed[v * 3 + 2] = (i * 0.5497004) % 1
        end[v] = e
      }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(seed, 3))
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1))
    this.lines = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute float aEnd; uniform float uFall; uniform vec3 uMove; varying float vA;
        void main() {
          vec3 box = vec3(44.0, 18.0, 44.0);
          vec3 p = mod(position * box + vec3(0.0, -uFall, 0.0) - cameraPosition, box) - box * 0.5;
          vA = (1.0 - aEnd * 0.9) * smoothstep(1.5, 5.0, length(p)) * smoothstep(22.0, 12.0, length(p));
          p += aEnd * (vec3(0.0, 0.55, 0.0) + uMove);
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vA; uniform float uAmount;
        void main() { gl_FragColor = vec4(vec3(0.62, 0.70, 0.78), vA * uAmount * 0.5);
          #include <colorspace_fragment>
        }`,
    }))
    this.lines.frustumCulled = false
    this.lines.visible = false
    this.lines.renderOrder = 5
  }
}

/** Soft round lights: lamps, brake lights, start lights. One draw call. */
export class Glow {
  readonly points: THREE.Points
  private readonly pos: Float32Array
  private readonly col: Float32Array
  private readonly size: Float32Array
  readonly uniforms = { uHalfH: { value: 450 } }
  constructor(
    readonly capacity: number,
    shared: SharedUniforms,
  ) {
    this.pos = new Float32Array(capacity * 3)
    this.col = new Float32Array(capacity * 3)
    this.size = new Float32Array(capacity)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3))
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1))
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { ...shared, ...this.uniforms },
      vertexShader: /* glsl */ `
        attribute vec3 aCol; attribute float aSize; varying vec3 vCol; uniform float uHalfH; uniform float uFogK;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float d = max(length(mv.xyz), 0.1);
          mv.xyz *= 1.0 - min(0.35 / d, 0.3); // a touch nearer, so a lamp is not cut by its own housing
          gl_Position = projectionMatrix * mv;
          float px = aSize * projectionMatrix[1][1] * uHalfH / d;
          gl_PointSize = aSize > 0.0 ? clamp(px, 2.0, 160.0) : 0.0;
          float f = d * uFogK * 0.55;
          vCol = aCol * min(px / 2.0, 1.0) * exp(-f * f);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          float a = pow(1.0 - r, 2.6) + 1.6 * smoothstep(0.2, 0.08, r);
          gl_FragColor = vec4(vCol * a, 1.0);
          ${OUT}
        }`,
    }))
    this.points.frustumCulled = false
  }
  set(i: number, x: number, y: number, z: number, size: number, r: number, g: number, b: number) {
    const k = i * 3
    this.pos[k] = x
    this.pos[k + 1] = y
    this.pos[k + 2] = z
    this.col[k] = r
    this.col[k + 1] = g
    this.col[k + 2] = b
    this.size[i] = size
  }
  commit() {
    const a = this.points.geometry.attributes
    a.position.needsUpdate = a.aCol.needsUpdate = a.aSize.needsUpdate = true
  }
}

/** Where a corner's label floats in the helicopter view: just outside the road. */
export function cornerAnchors(m: TrackModel, t: TrackData): { text: string; s: number; x: number; y: number; z: number }[] {
  const p = newPathPoint()
  const seen = new Set<string>()
  return t.corners
    .filter((c) => {
      const k = `${c.number}${c.letter}`
      return seen.has(k) ? false : (seen.add(k), true)
    })
    .map((c) => {
      samplePath(m, c.s, p)
      const side = bendAt(m, c.s) > 0 ? 1 : -1
      const lat = side * clamp(sampleArray(m, side < 0 ? m.vergeL : m.vergeR, c.s) + 2, 8, 18)
      return { text: `${c.number}${c.letter}`, s: mod(c.s, m.length), x: p.x - Math.cos(p.yaw) * lat, y: p.y + 3, z: p.z + Math.sin(p.yaw) * lat }
    })
}
