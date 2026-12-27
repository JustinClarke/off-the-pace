// The harbour: flat water, the quay between the road and it, piers and boats, and the land shaped to suit. Where things
// stand is numbers only, for the tests; the meshes are at the end.
import * as THREE from 'three'
import { mod, smoothstep } from '../../replay/onboard/math'
import { newPathPoint, sampleArray, samplePath, type TrackModel } from '../../replay/onboard/track'
import { NOISE_GLSL, type DuskUniforms } from './dusk'
import type { Identity } from './identity'
import { Clearance, randomFrom } from './plan'
import { isInland, nearest, within } from './town'

type Water = NonNullable<Identity['water']>
const BELOW = -5

export class Shore {
  /** Along the lap: the wall, and the edge of the quay straight out from it. x, y (street), z. */
  readonly wall: number[][] = []
  readonly edge: number[][] = []
  readonly s: number[] = []
  /** The water, as x, z. */
  readonly polygon: [number, number][]

  constructor(m: TrackModel, w: Water) {
    const p = newPathPoint()
    const span = mod(w.shore.to - w.shore.from, m.length)
    const side = w.shore.side === 'L' ? -1 : 1
    const verge = side < 0 ? m.vergeL : m.vergeR
    const offset = (s: number) => {
      const x = w.wider
      const more = x ? smoothstep(x.from - w.ease / 2, x.from + w.ease / 2, s) * smoothstep(x.to + w.ease / 2, x.to - w.ease / 2, s) : 0
      return w.shorePast + (x ? (x.past - w.shorePast) * more : 0)
    }
    const raw: { s: number; wall: number[]; edge: number[]; out: number }[] = []
    for (let d = 0; d <= span; d += 4) {
      const s = mod(w.shore.from + d, m.length)
      samplePath(m, s, p)
      const v = sampleArray(m, verge, s)
      let out = v + offset(s)
      // On the inside of a bend it cannot reach past the middle of the bend.
      const k = sampleArray(m, m.k, s)
      if (side * -k > 0) out = Math.min(out, Math.max(v + 1, 0.9 / Math.abs(k)))
      const at = (lat: number) => [p.x - Math.cos(p.yaw) * side * lat, p.y, p.z + Math.sin(p.yaw) * side * lat]
      raw.push({ s, wall: at(v), edge: at(out), out })
    }
    // Where the edge folds back over itself, or into another stretch of road, leave that point out.
    let last: number[] | null = null
    for (const r of raw) {
      const bad = raw.some((o) => Math.abs(mod(o.s - r.s + m.length / 2, m.length) - m.length / 2) > 8 && Math.hypot(o.wall[0] - r.edge[0], o.wall[2] - r.edge[2]) < Math.min(o.out, r.out) - (side < 0 ? m.vergeL[0] : m.vergeR[0]) - 1.5)
      if (!bad) last = r.edge
      if (!last) continue
      this.s.push(r.s)
      this.wall.push(r.wall)
      this.edge.push(last)
    }
    const line: [number, number][] = []
    for (const e of this.edge) {
      const prev = line[line.length - 1]
      if (!prev || Math.hypot(prev[0] - e[0], prev[1] - e[2]) > 1) line.push([e[0], e[2]])
    }
    this.polygon = [...line, ...w.outer]
  }

  inside(x: number, z: number): boolean {
    const P = this.polygon
    let in1 = false
    for (let i = 0, j = P.length - 1; i < P.length; j = i++)
      if ((P[i][1] > z) !== (P[j][1] > z) && x < ((P[j][0] - P[i][0]) * (z - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) in1 = !in1
    return in1
  }

  /** In the water, or within `by` metres of it. */
  private box: number[] | null = null

  near(x: number, z: number, by: number): boolean {
    this.box ??= this.polygon.reduce((b, [px, pz]) => [Math.min(b[0], px), Math.max(b[1], px), Math.min(b[2], pz), Math.max(b[3], pz)], [Infinity, -Infinity, Infinity, -Infinity])
    if (x < this.box[0] - by || x > this.box[1] + by || z < this.box[2] - by || z > this.box[3] + by) return false
    if (this.inside(x, z)) return true
    const P = this.polygon
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const dx = P[i][0] - P[j][0]
      const dz = P[i][1] - P[j][1]
      const t = Math.max(0, Math.min(1, ((x - P[j][0]) * dx + (z - P[j][1]) * dz) / (dx * dx + dz * dz || 1)))
      if (Math.hypot(x - P[j][0] - dx * t, z - P[j][1] - dz * t) < by) return true
    }
    return false
  }
}

/** 0 at the middle of the rock, 1 at its edge. */
export function rockAt(r: NonNullable<Identity['rock']>, x: number, z: number): number {
  const n = Math.hypot(...r.axis)
  const u = ((x - r.x) * r.axis[0] + (z - r.z) * r.axis[1]) / n / r.rx
  const v = ((x - r.x) * r.axis[1] - (z - r.z) * r.axis[0]) / n / r.rz
  return Math.hypot(u, v)
}

/**
 * Lower the land under the water and raise it inland, before anything is stood on it. Never within 10 m of a wall going
 * down, never within `from` metres of a road going up.
 */
export function shapeGround(ground: THREE.Mesh, m: TrackModel, id: Identity, shore: Shore | null) {
  const pos = ground.geometry.getAttribute('position') as THREE.BufferAttribute
  const P = pos.array as Float32Array
  const walls = new Clearance({ ...m, pit: null })
  const g = id.ground
  const raised: number[] = []
  let nx = 1
  while (P[nx * 3 + 2] === P[2]) nx++
  const rock = id.rock
  for (let v = 0; v < pos.count; v++) {
    const x = P[v * 3]
    const z = P[v * 3 + 2]
    if (rock) {
      // Sides about sixty degrees: full height 30 m in from the edge.
      const r = rockAt(rock, x, z)
      if (r < 1) P[v * 3 + 1] = Math.max(P[v * 3 + 1], Math.min(rock.high, (1 - r) * rock.rz * 1.7))
      if (r < 1.15) continue
    }
    if (shore && shore.near(x, z, 16)) {
      if (walls.room(x, z) >= 10) P[v * 3 + 1] = Math.min(P[v * 3 + 1], BELOW)
      continue
    }
    if (!g) continue
    const near = nearest(m, x, z)
    if (near.d < g.from || !isInland(m, id, x, z, near.i)) continue
    let low = m.y[near.i]
    for (let i = 0; i < m.n; i += 18) if ((m.x[i] - x) ** 2 + (m.z[i] - z) ** 2 < g.reach ** 2) low = Math.min(low, m.y[i])
    const y = Math.min(g.most, low + g.slope * (near.d - g.from))
    if (y > P[v * 3 + 1]) {
      P[v * 3 + 1] = y
      if (near.d > g.from + 25) raised.push(v)
    }
  }
  // Take the edge off where inland ends.
  for (let pass = 0; pass < 3; pass++)
    for (const v of raised) if (v > nx && v < pos.count - nx - 1) P[v * 3 + 1] = (P[v * 3 + 1] * 2 + P[(v - 1) * 3 + 1] + P[(v + 1) * 3 + 1] + P[(v - nx) * 3 + 1] + P[(v + nx) * 3 + 1]) / 6
  pos.needsUpdate = true
  ground.geometry.computeVertexNormals()
  ground.geometry.computeBoundingSphere()
}

// --- Boats --------------------------------------------------------------------------------------------------------

/** Middle of the hull at the waterline; yaw turns local +X (the bow) to where it points. */
export interface Boat { x: number; z: number; yaw: number; long: number; kind: 'big' | 'small'; seed: number }
export const BEAM = { big: 0.21, small: 0.3 }

export function boatCorners(b: Boat): [number, number][] {
  const cs = Math.cos(b.yaw)
  const sn = Math.sin(b.yaw)
  const half = (BEAM[b.kind] * b.long) / 2
  return [[-0.5, -1], [-0.5, 1], [0.2, -1], [0.2, 1], [0.5, 0]].map(([a, q]) => [b.x + cs * a * b.long + sn * q * half, b.z - sn * a * b.long + cs * q * half])
}

export function planBoats(m: TrackModel, w: Water, shore: Shore, seed: number): Boat[] {
  const rnd = randomFrom(seed + 5)
  const walls = new Clearance({ ...m, pit: null })
  const fits = (b: Boat) => boatCorners(b).every(([x, z]) => shore.inside(x, z) && walls.room(x, z) >= 8)
  const length = (kind: 'big' | 'small') => (kind === 'big' ? 25 + 20 * rnd() * rnd() : 8 + 6 * rnd())
  /** A boat whose stern is `gap` off the point, bow along dx, dz. */
  const moor = (x: number, z: number, dx: number, dz: number, gap: number, kind: 'big' | 'small', long: number): Boat => ({
    x: x + dx * (gap + long / 2), z: z + dz * (gap + long / 2), yaw: Math.atan2(-dz, dx), long, kind, seed: rnd(),
  })
  const clash = (list: Boat[], b: Boat) => list.some((o) => Math.hypot(o.x - b.x, o.z - b.z) < (o.long * BEAM[o.kind] + b.long * BEAM[b.kind]) / 2 + 1.2)

  const piers: Record<'big' | 'small', Boat[]> = { big: [], small: [] }
  for (const pier of w.piers) {
    const [ax, az] = pier.a
    const len = Math.hypot(pier.b[0] - ax, pier.b[1] - az)
    const tx = (pier.b[0] - ax) / len
    const tz = (pier.b[1] - az) / len
    for (const q of [-1, 1])
      for (let d = 4; d < len; ) {
        const long = length(pier.boats)
        const beam = long * BEAM[pier.boats]
        const b = moor(ax + tx * (d + beam / 2), az + tz * (d + beam / 2), -tz * q, tx * q, 3.5, pier.boats, long)
        d += beam + 1.5
        if (fits(b) && !clash(piers[pier.boats], b)) piers[pier.boats].push(b)
      }
  }
  // Along the shore first: those are the near ones.
  const out: Boat[] = []
  if (w.moorings) {
    let gone = 0
    for (let i = 1; i < shore.edge.length; i++) {
      const [x0, , z0] = shore.edge[i - 1]
      const [x, , z] = shore.edge[i]
      const step = Math.hypot(x - x0, z - z0)
      if (!within(shore.s[i], w.moorings) || step < 0.05) continue
      gone -= step
      if (gone > 0) continue
      // Straight out from the wall through this point.
      const ox = x - shore.wall[i][0]
      const oz = z - shore.wall[i][2]
      const o = Math.hypot(ox, oz)
      const long = rnd() < 0.35 ? length('small') + 4 : 20 + 16 * rnd()
      const kind = long < 20 ? 'small' : 'big'
      const b = moor(x, z, ox / o, oz / o, 3, kind, long)
      if (!fits(b) || clash(out, b)) continue
      out.push(b)
      gone = long * BEAM[kind] + 1.5
    }
  }
  // Then the piers, thinned evenly to the number wanted.
  for (const kind of ['big', 'small'] as const) {
    const all = piers[kind].filter((b) => !clash(out, b))
    const want = Math.min(all.length, w.boats[kind])
    for (let i = 0; i < want; i++) out.push(all[Math.floor((i * all.length) / want)])
  }
  return out
}

// --- Meshes -------------------------------------------------------------------------------------------------------

const vec = (h: string) => `vec3(${new THREE.Color(h).toArray().map((v) => v.toFixed(4)).join(', ')})`

const VERT = /* glsl */ `
  varying vec3 vP; varying vec3 vN; varying vec2 vU; varying float vDist;
  void main() { vP = position; vN = normal; vU = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`
const OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`

/** One flat sheet of water, rippled, mirroring the sky more the flatter it is seen. */
export function buildWater(u: DuskUniforms, w: Water, shore: Shore, light: string): THREE.Mesh {
  const flat = shore.polygon.map(([x, z]) => new THREE.Vector2(x, z))
  const faces = THREE.ShapeUtils.triangulateShape(flat, [])
  const pos: number[] = []
  for (const [x, z] of shore.polygon) pos.push(x, w.y, z)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(faces.flat())
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      varying vec3 vP; varying float vDist;
      void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP; varying float vDist; uniform float uTime;
      ${light}
      ${NOISE_GLSL}
      float swell(vec2 p) { return noise(p * 0.22 + uTime * vec2(0.21, 0.09)) + 0.45 * noise(p * 0.71 - uTime * vec2(0.17, 0.33)) + 0.18 * noise(p * 2.3 + uTime * vec2(0.4, -0.5)); }
      void main() {
        vec3 eye = normalize(cameraPosition - vP);
        vec2 p = vP.xz;
        float calm = exp(-vDist / 260.0);
        float h = swell(p);
        vec2 slope = vec2(swell(p + vec2(0.6, 0.0)) - h, swell(p + vec2(0.0, 0.6)) - h) * (0.35 * calm + 0.03);
        vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
        vec3 r = reflect(-eye, n);
        float f = 0.02 + 0.98 * pow(1.0 - clamp(dot(n, eye), 0.0, 1.0), 5.0);
        vec3 body = mix(${vec(w.shallow)}, ${vec(w.deep)}, smoothstep(30.0, 220.0, vDist)) * (daylight(vec3(0.0, 1.0, 0.0)) * 0.9 + 0.12);
        // Patches where the wind lies on it, and long streaks.
        body *= 0.78 + 0.42 * noise(p * 0.031 + 4.0) + 0.16 * (noise(p * vec2(0.012, 0.14)) - 0.5);
        vec3 sky = mix(horizonAt(vec2(1.0, 0.0)), vec3(0.10, 0.22, 0.48), clamp(r.y * 2.2, 0.0, 1.0));
        vec3 c = mix(body, sky, min(f * 0.7 + 0.03, 0.42));
        c *= 1.0 + (h - 0.8) * 0.45 * calm;
        // Sun on the ripples.
        float glint = pow(max(dot(r, uSun), 0.0), 140.0) * 2.2 + step(0.9, noise(p * 1.9 + uTime * 0.7)) * pow(max(dot(r, uSun), 0.0), 18.0) * 1.4;
        c += vec3(1.0, 0.96, 0.85) * glint * exp(-vDist / 150.0);
        gl_FragColor = vec4(fogged(c, vDist), 1.0);
        ${OUT}
      }`,
  }))
  mesh.matrixAutoUpdate = false
  return mesh
}

/** The quay from the wall out to the water, its face, and the piers. */
export function buildQuay(u: DuskUniforms, w: Water, shore: Shore, light: string, tunnels: NonNullable<Identity['tunnels']> = []): THREE.Mesh {
  const pos: number[] = []
  const uv: number[] = []
  const index: number[] = []
  const quad = (a: number[], b: number[], c: number[], d: number[], t: number[][]) => {
    const k = pos.length / 3
    pos.push(...a, ...b, ...c, ...d)
    for (const q of t) uv.push(...q)
    index.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  // uv: metres along, metres in from the edge. Negative on a face going down.
  for (let i = 1; i < shore.s.length; i++) {
    const s0 = shore.s[i - 1]
    const s1 = shore.s[i]
    if (tunnels.some((t) => s1 > t.from && s0 < t.to)) continue
    const a = shore.wall[i - 1]
    const b = shore.wall[i]
    const c = shore.edge[i]
    const d = shore.edge[i - 1]
    const deep0 = Math.hypot(a[0] - d[0], a[2] - d[2])
    const deep1 = Math.hypot(b[0] - c[0], b[2] - c[2])
    quad([a[0], a[1] - 0.35, a[2]], [b[0], b[1] - 0.35, b[2]], [c[0], c[1] - 0.35, c[2]], [d[0], d[1] - 0.35, d[2]], [[s0, deep0], [s1, deep1], [s1, 0], [s0, 0]])
    quad([d[0], d[1] - 0.35, d[2]], [c[0], c[1] - 0.35, c[2]], [c[0], BELOW, c[2]], [d[0], BELOW, d[2]], [[s0, -0.01], [s1, -0.01], [s1, BELOW - c[1]], [s0, BELOW - d[1]]])
  }
  for (const pier of w.piers) {
    const [ax, az] = pier.a
    const [bx, bz] = pier.b
    const len = Math.hypot(bx - ax, bz - az)
    const ox = (-(bz - az) / len) * 3
    const oz = ((bx - ax) / len) * 3
    const top = -0.6
    const c = [[ax + ox, az + oz], [bx + ox, bz + oz], [bx - ox, bz - oz], [ax - ox, az - oz]]
    quad(...(c.map(([x, z]) => [x, top, z]) as [number[], number[], number[], number[]]), [[0, 0], [len, 0], [len, 6], [0, 6]])
    for (let j = 0; j < 4; j++) {
      const [x0, z0] = c[j]
      const [x1, z1] = c[(j + 1) % 4]
      quad([x0, top, z0], [x1, top, z1], [x1, BELOW, z1], [x0, BELOW, z0], [[0, -0.01], [6, -0.01], [6, -2], [0, -2]])
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying vec2 vU; varying float vDist;
      ${light}
      ${NOISE_GLSL}
      void main() {
        vec3 c = ${vec(w.quay)} * 0.82;
        float fw = max(fwidth(vU.x), 1e-3);
        if (vU.y >= 0.0) {
          // Big slabs, a pale lip at the water and iron bollards behind it.
          vec2 q = vec2(vU.x / 3.0, vU.y / 2.0);
          vec2 e = abs(fract(q) - 0.5), f = max(fwidth(q), 1e-4);
          float joint = max(smoothstep(0.485 - f.x, 0.485, e.x), smoothstep(0.48 - f.y, 0.48, e.y)) * (1.0 - smoothstep(0.08, 0.3, max(f.x, f.y)));
          c *= (0.9 + 0.2 * hash(floor(q))) * (1.0 - 0.3 * joint) * (0.94 + 0.12 * noise(vP.xz * 0.35));
          c = mix(c, ${vec(w.quay)} * 1.12, 1.0 - smoothstep(0.5, 0.5 + fwidth(vU.y), vU.y));
          float post = 1.0 - smoothstep(0.17, 0.17 + max(fw, fwidth(vU.y)), length(vec2((fract(vU.x / 4.0) - 0.5) * 4.0, vU.y - 0.85)));
          c = mix(c, vec3(0.03, 0.033, 0.04), post);
        } else {
          c *= 0.82 * (0.85 + 0.3 * noise(vec2(vU.x * 0.5, vP.y * 2.0)));
          c = mix(c, vec3(0.03, 0.05, 0.045), 1.0 - smoothstep(-1.45, -1.0, vP.y));
        }
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        if (vU.y >= 0.0) n = vec3(0.0, 1.0, 0.0);
        gl_FragColor = vec4(fogged(c * (daylight(n) + 0.05), vDist), 1.0);
        ${OUT}
      }`,
  }))
  mesh.matrixAutoUpdate = false
  return mesh
}

/** Flat faces; aPart: 0 hull, 1 deck, 2 cabin side, 3 cabin top, 4 rig. uv.y = 0..1 up a side. */
function boatShape(big: boolean): THREE.BufferGeometry {
  const pos: number[] = []
  const uv: number[] = []
  const part: number[] = []
  const tri = (a: number[], b: number[], c: number[], p: number, t: number[] = [0, 0, 1, 0, 1, 1]) => {
    pos.push(...a, ...b, ...c)
    uv.push(...t)
    part.push(p, p, p)
  }
  const quad = (a: number[], b: number[], c: number[], d: number[], p: number) => {
    tri(a, b, c, p, [0, 0, 1, 0, 1, 1])
    tri(a, c, d, p, [0, 0, 1, 1, 0, 1])
  }
  const h = big ? BEAM.big / 2 : BEAM.small / 2
  const free = big ? 0.075 : 0.085
  // Hull: a pointed plan, flaring from the water to the deck.
  const plan = [[-0.5, -h], [0.18, -h], [0.5, 0], [0.18, h], [-0.5, h]]
  const foot = plan.map(([x, z]) => [x > 0.4 ? 0.44 : x, 0, z * 0.84])
  const rim = plan.map(([x, z]) => [x, x > 0.1 ? free * 1.25 : free, z])
  for (let i = 0; i < 5; i++) quad(foot[i], foot[(i + 1) % 5], rim[(i + 1) % 5], rim[i], 0)
  for (let i = 1; i < 4; i++) tri(rim[0], rim[i], rim[i + 1], 1)
  /** A storey: length from x0 to x1 at its foot, raked at the front. */
  const house = (x0: number, x1: number, y0: number, y1: number, w: number, back: boolean) => {
    const top = x1 - (y1 - y0) * 1.6
    const a = [x0, y0, -w], b = [x1, y0, -w], c = [x1, y0, w], d = [x0, y0, w]
    const e = [x0 + 0.015, y1, -w * 0.88], f = [top, y1, -w * 0.88], g = [top, y1, w * 0.88], i = [x0 + 0.015, y1, w * 0.88]
    quad(a, b, f, e, 2)
    quad(c, d, i, g, 2)
    quad(b, c, g, f, 2)
    if (back) quad(d, a, e, i, 2)
    quad(e, f, g, i, 3)
  }
  if (big) {
    house(-0.3, 0.22, free, free + 0.052, h * 0.76, true)
    house(-0.22, 0.08, free + 0.052, free + 0.098, h * 0.6, true)
    // A radar arch and a mast.
    const y = free + 0.098
    quad([-0.12, y, -0.004], [-0.085, y, -0.004], [-0.115, y + 0.075, -0.002], [-0.13, y + 0.075, -0.002], 4)
    quad([-0.13, y + 0.055, -h * 0.4], [-0.11, y + 0.055, -h * 0.4], [-0.11, y + 0.055, h * 0.4], [-0.13, y + 0.055, h * 0.4], 4)
  } else house(-0.2, 0.14, free, free + 0.09, h * 0.62, false)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1))
  g.computeVertexNormals()
  return g
}

/** Two shapes, each one draw. They never move. */
export function buildBoats(u: DuskUniforms, boats: Boat[], level: number, light: string): THREE.InstancedMesh[] {
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      attribute float aPart; attribute float aSeed; varying vec2 vU; varying float vPart; varying float vSeed; varying vec3 vN; varying float vDist; varying float vX;
      void main() {
        vU = uv; vPart = aPart; vSeed = aSeed; vX = position.x * length(instanceMatrix[0].xyz);
        vN = normalize(mat3(instanceMatrix) * normal);
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vU; varying float vPart; varying float vSeed; varying vec3 vN; varying float vDist; varying float vX;
      ${light}
      void main() {
        int part = int(vPart + 0.5);
        vec3 white = ${vec('#eef1f2')} * 0.82;
        float fw = max(fwidth(vU.y), 1e-3), fx = max(fwidth(vX), 1e-3);
        float near = 1.0 - smoothstep(0.1, 0.5, fx);
        vec3 c = white;
        if (part == 0) {
          // One in six has a dark hull; all have a boot line at the water and a row of ports.
          vec3 hull = vSeed < 0.1 ? ${vec('#1d2c4a')} : vSeed < 0.16 ? ${vec('#2b3238')} : white;
          c = mix(vSeed < 0.55 ? ${vec('#7a2a24')} : ${vec('#14303f')}, hull, smoothstep(0.16, 0.16 + fw, vU.y));
          float port = step(abs(vU.y - 0.6), 0.1) * step(0.45, fract(vX / 1.9)) * near;
          c = mix(c, ${vec('#1b2530')}, port);
          c = mix(c, c * 1.25, smoothstep(0.9 - fw, 0.9, vU.y));
        } else if (part == 1) c = ${vec('#cdb895')} * 0.8;
        else if (part == 2) {
          float band = smoothstep(0.3 - fw, 0.3 + fw, vU.y) * (1.0 - smoothstep(0.72 - fw, 0.72 + fw, vU.y));
          c = mix(white, ${vec('#1b2530')} + vec3(0.02, 0.05, 0.09) * vU.y, band * mix(0.85, step(0.12, fract(vX / 1.4)), near));
        } else if (part == 4) c = ${vec('#b9bec2')};
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        if (part == 1 || part == 3) n = vec3(0.0, 1.0, 0.0);
        gl_FragColor = vec4(fogged(c * (daylight(n) * 0.82 + 0.1), vDist), 1.0);
        ${OUT}
      }`,
  })
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const at = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const mat = new THREE.Matrix4()
  return (['big', 'small'] as const).map((kind) => {
    const list = boats.filter((b) => b.kind === kind)
    const shape = boatShape(kind === 'big')
    const mesh = new THREE.InstancedMesh(shape, material, Math.max(1, list.length))
    const seed = new Float32Array(Math.max(1, list.length))
    list.forEach((b, i) => {
      q.setFromAxisAngle(up, b.yaw)
      mesh.setMatrixAt(i, mat.compose(at.set(b.x, level, b.z), q, scale.set(b.long, b.long, b.long)))
      seed[i] = b.seed
    })
    shape.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1))
    mesh.count = list.length
    mesh.computeBoundingSphere()
    mesh.matrixAutoUpdate = false
    return mesh
  })
}
