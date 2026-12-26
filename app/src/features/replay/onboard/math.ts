// Pure maths for the 3D view. No three.js here, so every function can be unit tested without WebGL.

export const TAU = Math.PI * 2
export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x)
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k
export const smoothstep = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a), 0, 1)
  return k * k * (3 - 2 * k)
}
/** Positive modulo. */
export const mod = (x: number, n: number) => ((x % n) + n) % n
/** Shortest signed angle, in (-PI, PI]. */
export const wrapAngle = (a: number) => a - TAU * Math.ceil((a - Math.PI) / TAU)

/** Frame-rate independent ease towards a target. `tau` = seconds to close 63% of the gap. */
export const damp = (cur: number, target: number, tau: number, dt: number) =>
  tau <= 0 ? target : target + (cur - target) * Math.exp(-dt / tau)

/** Gaussian blur of a closed (wrapping) signal, as three box passes: O(n) whatever the width. Returns a new array. */
export function blurClosed(src: ArrayLike<number>, step: number, sigma: number): Float64Array {
  const n = src.length
  let a = Float64Array.from(src)
  const s = sigma / step
  const r = Math.min(Math.floor((n - 1) / 2), Math.max(0, Math.round((Math.sqrt(4 * s * s + 1) - 1) / 2)))
  if (r === 0) return a
  for (let pass = 0; pass < 3; pass++) {
    const b = new Float64Array(n)
    let sum = 0
    for (let k = -r; k <= r; k++) sum += a[mod(k, n)]
    for (let i = 0; i < n; i++) {
      b[i] = sum / (2 * r + 1)
      sum += a[(i + r + 1) % n] - a[mod(i - r, n)]
    }
    a = b
  }
  return a
}

/** Lowest value within +-r samples of a closed signal. */
export function minClosed(src: ArrayLike<number>, r: number): Float64Array {
  const n = src.length
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let m = Infinity
    for (let k = -r; k <= r; k++) m = Math.min(m, src[mod(i + k, n)])
    out[i] = m
  }
  return out
}

export interface Motion {
  /** metres */
  p: number
  /** metres per second */
  v: number
  /** metres per second squared */
  a: number
}

/**
 * Smooth motion through noisy samples: a weighted quadratic fitted around `t`, with speed as the derivative.
 *
 * Plain interpolation passes through every sample, so a metre of position noise becomes a visible lurch four times a
 * second. This fit uses all samples within `h` seconds with weights that fade smoothly to zero, so position, speed AND
 * acceleration are continuous in t. It keeps no state: a seek lands exactly where playing would have.
 */
export class LocalFit {
  private a00 = 0
  private a01 = 0
  private a02 = 0
  private a11 = 0
  private a12 = 0
  private a22 = 0
  private b0 = 0
  private b1 = 0
  private b2 = 0
  private n = 0
  private lo = 0
  private hi = 0
  private w0 = 0
  constructor(
    readonly h: number,
    /** Weight of a speed sample (m/s) against a position sample (m). */
    readonly speedWeight = 0.25,
  ) {}

  begin() {
    this.a00 = this.a01 = this.a02 = this.a11 = this.a12 = this.a22 = 0
    this.b0 = this.b1 = this.b2 = this.w0 = 0
    this.n = 0
    this.lo = Infinity
    this.hi = -Infinity
  }

  /** dt = sample time minus t. v = null when there is no speed. */
  add(dt: number, p: number, v: number | null) {
    const u = dt / this.h
    if (u <= -1 || u >= 1) return
    const q = 1 - u * u
    const w = q * q * q
    const c = (dt * dt) / 2
    this.a00 += w
    this.a01 += w * dt
    this.a02 += w * c
    this.a11 += w * dt * dt
    this.a12 += w * dt * c
    this.a22 += w * c * c
    this.b0 += w * p
    this.b1 += w * p * dt
    this.b2 += w * p * c
    this.w0 += w
    this.n++
    if (dt < this.lo) this.lo = dt
    if (dt > this.hi) this.hi = dt
    if (v !== null) {
      const l = w * this.speedWeight
      this.a11 += l
      this.a12 += l * dt
      this.a22 += l * dt * dt
      this.b1 += l * v
      this.b2 += l * v * dt
    }
  }

  solve(out: Motion): boolean {
    if (this.n === 0 || this.w0 < 1e-9) return false
    const { a00, a01, a02, a11, a12, a22, b0, b1, b2 } = this
    if (this.n >= 3 && this.hi - this.lo > this.h * 0.6) {
      const c00 = a11 * a22 - a12 * a12
      const c01 = a02 * a12 - a01 * a22
      const c02 = a01 * a12 - a02 * a11
      const det = a00 * c00 + a01 * c01 + a02 * c02
      if (Math.abs(det) > 1e-12) {
        const c11 = a00 * a22 - a02 * a02
        const c12 = a01 * a02 - a00 * a12
        const c22 = a00 * a11 - a01 * a01
        out.p = (c00 * b0 + c01 * b1 + c02 * b2) / det
        out.v = (c01 * b0 + c11 * b1 + c12 * b2) / det
        out.a = (c02 * b0 + c12 * b1 + c22 * b2) / det
        return true
      }
    }
    const det = a00 * a11 - a01 * a01
    if (this.n >= 2 && det > 1e-9) {
      out.p = (a11 * b0 - a01 * b1) / det
      out.v = (a00 * b1 - a01 * b0) / det
    } else {
      out.p = b0 / a00
      out.v = 0
    }
    out.a = 0
    return true
  }
}

/** Vertical field of view that keeps at least `minHorizontal` degrees across, so a phone held upright still sees the road. */
export function fitFov(vertical: number, aspect: number, minHorizontal: number): number {
  const r = Math.PI / 180
  const v = 2 * Math.atan(Math.tan((minHorizontal * r) / 2) / aspect) / r
  return clamp(Math.max(vertical, v), 20, 100)
}

/** Ease for camera moves: starts and ends at rest, no overshoot. */
export const easeInOut = (k: number) => {
  const x = clamp(k, 0, 1)
  return x * x * x * (x * (x * 6 - 15) + 10)
}
