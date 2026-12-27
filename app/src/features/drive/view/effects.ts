// Smoke, dust, sparks and tyre marks. Every array is made once; one draw call for the particles and one for the marks.
import * as THREE from 'three'
import { clamp, smoothstep } from '../../replay/onboard/math'
import { FOG_GLSL, type SharedUniforms } from '../../replay/onboard/road'
import type { TrackModel } from '../../replay/onboard/track'
import type { CarSim } from '../core/types'
import { WHEEL_AT } from './car'
import { groundY, locate, type Spot } from './ground'

const N = 900
const MARKS = 2600
const HALF_TYRE = 0.15

const enum Kind { Smoke, Dust, Spark, Fire }

/** Repeatable noise: the same drive gives the same picture. */
let seed = 1
const rnd = () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

export class Effects {
  readonly points: THREE.Points
  readonly marks: THREE.Mesh
  readonly uniforms = { uHalfH: { value: 450 } }
  /** Colour of smoke and dust, and how much a spark hides what is behind it. A circuit in daylight changes them. */
  readonly smoke: [number, number, number] = [0.56, 0.58, 0.61]
  readonly dust: [number, number, number] = [0.36, 0.315, 0.265]
  sparkCover = 0
  /** Live particles last frame. */
  alive = 0
  private readonly pos = new Float32Array(N * 3)
  private readonly look = new Float32Array(N * 4)
  private readonly size = new Float32Array(N)
  private readonly vel = new Float32Array(N * 3)
  private readonly life = new Float32Array(N)
  private readonly span = new Float32Array(N).fill(1)
  private readonly kind = new Uint8Array(N)
  private readonly girth = new Float32Array(N)
  private readonly power = new Float32Array(N)
  private readonly floor = new Float32Array(N)
  private next = 0
  private quiet = true
  private readonly owed = new Float32Array(4)

  private readonly markPos = new Float32Array(MARKS * 12)
  private readonly markInk = new Float32Array(MARKS * 4)
  private readonly last = new Float32Array(4 * 3)
  private readonly edge = new Float32Array(4 * 6)
  private readonly drawing = new Uint8Array(4)
  private readonly ink = new Float32Array(4)
  private head = 0
  private readonly posRange = { start: 0, count: 0 }
  private readonly inkRange = { start: 0, count: 0 }
  private readonly spot: Spot = { s: 0, lat: 0 }

  constructor(private readonly track: TrackModel, shared: SharedUniforms) {
    const g = new THREE.BufferGeometry()
    const dyn = (a: Float32Array, n: number) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('position', dyn(this.pos, 3))
    g.setAttribute('aLook', dyn(this.look, 4))
    g.setAttribute('aSize', dyn(this.size, 1))
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // Colour is already multiplied by cover, so sparks (no cover) add light and smoke hides what is behind it. These are
      // screen colours: tone mapping them after that multiplication would turn grey smoke blue.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...shared, ...this.uniforms },
      vertexShader: /* glsl */ `
        attribute vec4 aLook; attribute float aSize; varying vec4 vLook; varying float vDist; uniform float uHalfH;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vDist = max(length(mv.xyz), 0.1);
          gl_Position = projectionMatrix * mv;
          // Depth is taken a little nearer, so a puff is not sliced flat where it meets the road.
          vec4 near = projectionMatrix * vec4(mv.xyz * (1.0 - min(aSize * 0.5, 0.6) / max(vDist, 2.0)), 1.0);
          gl_Position.z = near.z / near.w * gl_Position.w;
          float px = aSize * projectionMatrix[1][1] * uHalfH / vDist;
          gl_PointSize = aSize > 0.0 ? clamp(px, 1.5, 420.0) : 0.0;
          // Thin out against the lens, so a cloud never blinds the driver.
          vLook = aLook * smoothstep(1.0, 4.5, vDist);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vLook; varying float vDist;
        ${FOG_GLSL}
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          float a = 1.0 - smoothstep(0.0, 1.0, r);
          float f = vDist * uFogK;
          gl_FragColor = vec4(vLook.rgb, vLook.a) * a * exp(-f * f);
        }`,
    }))
    this.points.frustumCulled = false
    this.points.renderOrder = 6

    const m = new THREE.BufferGeometry()
    const index = new Uint32Array(MARKS * 6)
    for (let i = 0; i < MARKS; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6)
    m.setAttribute('position', dyn(this.markPos, 3))
    m.setAttribute('aInk', dyn(this.markInk, 1))
    m.setIndex(new THREE.BufferAttribute(index, 1))
    this.marks = new THREE.Mesh(m, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      uniforms: { ...shared },
      vertexShader: /* glsl */ `
        attribute float aInk; varying float vInk; varying float vDist;
        void main() { vInk = aInk; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        varying float vInk; varying float vDist;
        void main() { gl_FragColor = vec4(vec3(0.004), vInk * exp(-vDist / 160.0)); }`,
    }))
    this.marks.frustumCulled = false
    this.marks.matrixAutoUpdate = false
  }

  /** The car was put somewhere else: stop the marks and clear the air. */
  cut() {
    this.drawing.fill(0)
    this.life.fill(0)
    this.size.fill(0)
    this.owed.fill(0)
    this.quiet = false
  }

  private spawn(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, span: number, girth: number, power: number) {
    const i = this.next
    this.next = (i + 1) % N
    const k = i * 3
    this.kind[i] = kind
    this.pos[k] = x
    this.pos[k + 1] = y
    this.pos[k + 2] = z
    this.vel[k] = vx
    this.vel[k + 1] = vy
    this.vel[k + 2] = vz
    this.life[i] = this.span[i] = span
    this.girth[i] = girth
    this.power[i] = power
    this.floor[i] = y
    this.quiet = false
  }

  update(car: Readonly<CarSim>, frame: THREE.Matrix4, dt: number, calm: boolean) {
    const e = frame.elements
    const speed = Math.hypot(car.v, car.vLat)
    // World velocity of the car.
    const sn = Math.sin(car.yaw)
    const cs = Math.cos(car.yaw)
    const wx = sn * car.v - cs * car.vLat
    const wz = cs * car.v + sn * car.vLat
    const step = Math.min(dt, 0.05)

    this.posRange.count = this.inkRange.count = 0
    for (let w = 0; w < 4; w++) {
      const [lx, lz] = WHEEL_AT[w]
      const x = e[0] * lx + e[8] * lz + e[12]
      const y = e[1] * lx + e[9] * lz + e[13]
      const z = e[2] * lx + e[10] * lz + e[14]
      const slip = w < 2 ? car.slipFront : car.slipRear
      const surface = car.wheels[w]
      const slide = smoothstep(1, 1.9, slip) * smoothstep(2, 9, Math.max(speed, slip > 1 && car.throttle > 0.5 ? 6 : 0))
      const dust = surface === 'verge' ? smoothstep(4, 28, speed) : 0
      const rate = dust > 0 ? dust * 34 : slide * (12 + 28 * smoothstep(8, 45, speed))
      this.owed[w] = Math.min(4, this.owed[w] + rate * step * (calm ? 0.5 : 1))
      while (this.owed[w] >= 1) {
        this.owed[w]--
        const j = rnd() - 0.5
        const q = rnd() - 0.5
        if (dust > 0) this.spawn(Kind.Dust, x + j * 0.4, y + 0.12, z + q * 0.4, wx * 0.62 + j * 3, 0.7 + rnd() * 1.6, wz * 0.62 + q * 3, 0.55 + rnd() * 0.6, 0.55, 0.34 * dust)
        else this.spawn(Kind.Smoke, x + j * 0.25, y + 0.1, z + q * 0.25, wx * 0.66 + j * 1.6, 0.5 + rnd() * 0.8, wz * 0.66 + q * 1.6, 0.6 + rnd() * 0.6, 0.5, 0.42 * slide)
      }
      this.mark(w, x, z, car.s, speed, surface === 'verge' ? 0.3 * smoothstep(2, 10, speed) : 0.62 * smoothstep(0.95, 1.7, slip))
    }
    this.commitMarks()

    if (car.hit > 1.5) this.sparks(car, e, wx, wz, clamp(car.hit * 1.6, 5, 26))
    // The floor touching a kerb at speed.
    else if (speed > 42 && (car.wheels[2] === 'kerb' || car.wheels[3] === 'kerb') && rnd() < step * 14) this.sparks(car, e, wx, wz, 2)

    this.fly(step)
  }

  /** A fan of sparks going straight up, for the end of a good lap. The caller stands it behind a wall. */
  fountain(x: number, y: number, z: number) {
    for (let i = 0; i < 64; i++) {
      const a = rnd() * 6.283
      const out = rnd() * 1.5
      this.spawn(Kind.Fire, x, y, z, Math.cos(a) * out, 7 + rnd() * 13, Math.sin(a) * out, 0.7 + rnd() * 0.9, 0.24 + rnd() * 0.26, 1)
    }
  }

  private sparks(car: Readonly<CarSim>, e: number[], wx: number, wz: number, count: number) {
    const side = car.lat > 0 ? 1 : -1
    const wall = car.hit > 1.5
    const lz = wall ? 0.95 * side : 0
    // Thrown back off the wall, on to the side the camera can see.
    const ox = Math.cos(car.yaw) * side
    const oz = -Math.sin(car.yaw) * side
    for (let i = 0; i < count; i++) {
      const lx = wall ? 2.4 - rnd() * 4.4 : -2.2
      const j = rnd() - 0.5
      const q = rnd() - 0.5
      const away = wall ? 1 + rnd() * 5 : 0
      this.spawn(
        Kind.Spark, e[0] * lx + e[8] * lz + e[12], e[1] * lx + e[9] * lz + e[13] + 0.08, e[2] * lx + e[10] * lz + e[14],
        wx * (0.6 + rnd() * 0.4) + j * 3 + ox * away, 1 + rnd() * 3.6, wz * (0.6 + rnd() * 0.4) + q * 3 + oz * away, 0.25 + rnd() * 0.45, 0.14, 1,
      )
    }
  }

  private fly(dt: number) {
    if (this.quiet) return
    const { pos, vel, life, look, size } = this
    let alive = 0
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) continue
      life[i] -= dt
      if (life[i] <= 0) {
        size[i] = 0
        continue
      }
      alive++
      const k = i * 3
      const c = i * 4
      const fire = this.kind[i] === Kind.Fire
      const spark = fire || this.kind[i] === Kind.Spark
      const drag = Math.exp(-dt * (spark ? 0.8 : 2.4))
      vel[k] *= drag
      vel[k + 2] *= drag
      vel[k + 1] = spark ? vel[k + 1] - 9.8 * dt : vel[k + 1] * drag
      pos[k] += vel[k] * dt
      pos[k + 1] += vel[k + 1] * dt
      pos[k + 2] += vel[k + 2] * dt
      if (spark && !fire && pos[k + 1] < this.floor[i] && vel[k + 1] < 0) vel[k + 1] *= -0.4
      const t = 1 - life[i] / this.span[i]
      if (spark) {
        const b = 1 - t
        size[i] = this.girth[i]
        look[c] = b
        look[c + 1] = 0.78 * b
        look[c + 2] = 0.4 * b
        look[c + 3] = this.sparkCover * b
        continue
      }
      size[i] = this.girth[i] + Math.sqrt(t) * 2.7
      pos[k + 1] = Math.max(pos[k + 1], this.floor[i] + size[i] * 0.22)
      const a = this.power[i] * smoothstep(-0.04, 0.05, t) * (1 - t) ** 1.4
      const tone = this.kind[i] === Kind.Dust ? this.dust : this.smoke
      look[c] = a * tone[0]
      look[c + 1] = a * tone[1]
      look[c + 2] = a * tone[2]
      look[c + 3] = a
    }
    this.alive = alive
    // One more upload after the last one dies, so nothing is left hanging.
    if (!alive) this.quiet = true
    const at = this.points.geometry.attributes
    at.position.needsUpdate = at.aLook.needsUpdate = at.aSize.needsUpdate = true
  }

  private mark(w: number, x: number, z: number, near: number, speed: number, ink: number) {
    const k = w * 3
    if (ink < 0.04 || speed < 1.5) {
      this.drawing[w] = 0
      return
    }
    const dx = x - this.last[k]
    const dz = z - this.last[k + 2]
    const d = Math.hypot(dx, dz)
    const starting = !this.drawing[w]
    if (!starting && d < 0.35 + speed * 0.008) return
    locate(this.track, x, z, near, this.spot)
    const y = groundY(this.track, this.spot.s, this.spot.lat) + 0.012
    const o = w * 6
    if (!starting) {
      // Across the way this wheel is moving.
      const ax = (-dz / d) * HALF_TYRE
      const az = (dx / d) * HALF_TYRE
      const i = this.head
      this.head = (i + 1) % MARKS
      const p = i * 12
      if (!this.posRange.count) this.posRange.start = p
      if (!this.inkRange.count) this.inkRange.start = i * 4
      const a = this.markPos
      for (let q = 0; q < 6; q++) a[p + q] = this.drawing[w] === 1 ? this.last[k + (q % 3)] : this.edge[o + q]
      if (this.drawing[w] === 1) {
        a[p] += ax
        a[p + 2] += az
        a[p + 3] -= ax
        a[p + 5] -= az
      }
      a[p + 6] = this.edge[o] = x + ax
      a[p + 7] = this.edge[o + 1] = y
      a[p + 8] = this.edge[o + 2] = z + az
      a[p + 9] = this.edge[o + 3] = x - ax
      a[p + 10] = this.edge[o + 4] = y
      a[p + 11] = this.edge[o + 5] = z - az
      this.markInk[i * 4] = this.markInk[i * 4 + 1] = this.ink[w]
      this.markInk[i * 4 + 2] = this.markInk[i * 4 + 3] = ink
      this.posRange.count += 12
      this.inkRange.count += 4
      this.drawing[w] = 2
    } else this.drawing[w] = 1
    this.ink[w] = starting ? 0 : ink
    this.last[k] = x
    this.last[k + 1] = y
    this.last[k + 2] = z
  }

  /** Send only the few marks laid this frame. */
  private commitMarks() {
    if (!this.posRange.count) return
    const at = this.marks.geometry.attributes
    const send = (a: THREE.BufferAttribute, range: { start: number; count: number }) => {
      // Wrapped past the end of the ring: send the lot, once in a long while.
      if (range.start + range.count <= a.array.length) a.updateRanges.push(range)
      a.needsUpdate = true
    }
    send(at.position as THREE.BufferAttribute, this.posRange)
    send(at.aInk as THREE.BufferAttribute, this.inkRange)
  }
}
