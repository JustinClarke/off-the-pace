// The road: one mesh for the lap (road, kerbs, verge, skirt) and one for the pit lane, sharing a shader that paints
// every line from metres along and across. Painting in the shader means nothing lies on top of anything, so nothing flickers.
import * as THREE from 'three'
import { smoothstep } from './math'
import { APRON, PIT_HALF, PIT_LIFT, type TrackModel } from './track'

export interface SharedUniforms {
  [name: string]: THREE.IUniform
  uAccent: { value: THREE.Color }
  uFog: { value: THREE.Color }
  uFogK: { value: number }
  uStatus: { value: THREE.Color }
}

export const FOG_GLSL = /* glsl */ `
uniform vec3 uFog; uniform float uFogK;
vec3 fogged(vec3 c, float d) { float f = d * uFogK; return mix(uFog, c, exp(-f * f)); }
`

const ROAD_VERT = /* glsl */ `
attribute vec4 aRoad;  // lateral m, half width, metres along, kerb strength
varying vec4 vRoad; varying float vDist; varying vec3 vN; varying vec3 vP;
void main() {
  vRoad = aRoad; vN = normal; vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`

const ROAD_FRAG = /* glsl */ `
varying vec4 vRoad; varying float vDist; varying vec3 vN; varying vec3 vP;
uniform vec3 uAccent; uniform vec2 uCar; uniform float uLength; uniform float uGlow; uniform float uPit; uniform float uWet;
uniform sampler2D uPaint; uniform float uPaintOn; uniform sampler2D uMarks; uniform vec3 uMine; uniform vec3 uRival; uniform float uLevel;
${FOG_GLSL}
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// A band [a, b] softened by the pixel footprint w, so thin lines fade with distance instead of crawling.
float band(float x, float a, float b, float w) { return clamp((min(x + w * 0.5, b) - max(x - w * 0.5, a)) / w, 0.0, 1.0); }
void main() {
  float lat = vRoad.x, halfW = vRoad.y, s = vRoad.z;
  float d = abs(lat);
  float fl = max(fwidth(lat), 1e-4), fs = max(fwidth(s), 1e-4);
  float detail = exp(-vDist / 90.0);

  // Asphalt: fine grain close up, long patches further out, rubber worn dark on the racing line.
  vec3 road = vec3(0.040, 0.045, 0.055);
  float grain = noise(vec2(s * 0.9, lat * 13.0)) * 0.6 + noise(vec2(s * 0.23, lat * 5.0)) * 0.4;
  road *= 1.0 + (grain - 0.5) * 0.5 * exp(-fl * 14.0) + (noise(vec2(s * 0.05, lat * 0.4)) - 0.5) * 0.35;
  road *= 1.0 - 0.34 * exp(-lat * lat / 3.2) * (1.0 - uPit);
  road *= 0.86 + 0.5 * pow(0.5 + 0.5 * cos(s * 6.28318 / 48.0), 2.0) * exp(-vDist / 420.0);
  // Wet: darker underfoot, and a mirror of the sky glow towards the horizon.
  vec3 eye = normalize(cameraPosition - vP);
  float sheen = pow(1.0 - clamp(eye.y, 0.0, 1.0), 9.0) * (0.75 + 0.5 * noise(vec2(s * 0.12, lat * 0.7)));
  road = mix(road, road * 0.62 + (uFog * 3.2 + uAccent * 0.02) * sheen, uWet);

  // Verge.
  vec3 grass = vec3(0.0075, 0.0125, 0.0115) * (1.0 + (noise(vec2(s * 0.5, lat * 2.2)) - 0.5) * 0.7 * detail);
  grass *= 1.0 + 0.35 * step(0.5, fract(s / 24.0)) * exp(-vDist / 260.0);

  float edge = halfW;
  float onRoad = 1.0 - smoothstep(edge - fl * 0.5, edge + fl * 0.5, d);
  if (uPit > 0.5) {
    // In front of the garages: concrete, marked out in bays.
    vec3 slab = road * 1.35 + vec3(0.10) * band(abs(fract(s / 13.0) - 0.5) * 13.0, 0.0, 0.09, fs) * exp(-vDist / 90.0);
    grass = mix(grass, slab, clamp(vRoad.w, 0.0, 1.0));
  }
  vec3 c = mix(grass, road, onRoad);

  // Kerb: outside the white line, growing and fading with the corner.
  float kw = 1.35 * vRoad.w * (1.0 - uPit);
  float kerb = band(d, edge, edge + kw, fl) * step(0.12, vRoad.w) * (1.0 - uPit);
  float stripe = smoothstep(-0.5, 0.5, (abs(fract(s / 3.2) - 0.5) - 0.25) / max(fs / 3.2, 0.02));
  stripe = mix(stripe, 0.5, smoothstep(0.25, 0.9, fs / 3.2));
  vec3 kerbCol = mix(vec3(0.42, 0.45, 0.48), uAccent * 0.4 + 0.01, stripe);
  c = mix(c, kerbCol, kerb);

  // White edge line, never thinner than about a pixel nearby.
  float lw = 0.17 + min(fl * 0.55, 0.22);
  float line = band(d, edge - 0.12 - lw, edge - 0.12, fl);
  c = mix(c, vec3(0.62, 0.66, 0.7), line * (uPit > 0.5 ? 0.55 : 0.92));

  if (uPit < 0.5) {
    // Start line: two rows of chequers.
    float along = s > uLength * 0.5 ? s - uLength : s;
    float box = band(along, -0.8, 0.8, fs) * onRoad;
    float ch = mod(floor(along / 0.8) + floor(lat / 0.8), 2.0);
    c = mix(c, vec3(mix(0.02, 0.7, ch)), box);

    // Per-segment paint, for comparing two laps. Off unless something sets it.
    if (uPaintOn > 0.5) {
      vec4 p = texture2D(uPaint, vec2(s / uLength, 0.5));
      vec4 m = texture2D(uMarks, vec2(s / uLength, 0.5));
      float lane = onRoad * (1.0 - line);
      // Rungs where the rival gains, as on the map, so the road does not rely on colour. They melt together far off.
      float rung = mix(band(abs(fract(s / 5.0) - 0.5) * 5.0, 0.0, 0.7, fs), 0.28, smoothstep(1.5, 5.0, fs));
      // Strong down both sides, faint in the middle: the cars have to stand out against it.
      float side = mix(0.1, 1.0, smoothstep(edge * 0.45, edge * 0.62, d));
      c = mix(c, p.rgb * (0.8 + 0.4 * grain * detail), p.a * side * lane * (1.0 - 0.8 * rung * m.r));
      // Where braking begins: chevrons on a dark patch, each car on its own half. Soft ends, because the place is not exact.
      float half1 = 1.0 - smoothstep(-0.25, -0.05, lat), half2 = smoothstep(0.05, 0.25, lat);
      float on = max(m.a, max(m.g * half1, m.b * half2)) * lane;
      float mid = m.a > 0.02 ? lat : d - edge * 0.5;
      float wave = fract((s - abs(mid) * 0.7) / 3.2);
      float chev = mix(smoothstep(0.0, 0.08, wave) * (1.0 - smoothstep(0.5, 0.58, wave)), 0.55, smoothstep(1.0, 3.0, fs));
      vec3 mark = m.a > 0.02 ? vec3(0.42, 0.45, 0.48) : (lat < 0.0 ? uMine : uRival) * 0.85;
      c = mix(c, mix(road * 0.4, mark, chev), on * 0.85);
      // The dashed line both cars are set level at.
      if (uLevel >= 0.0) c = mix(c, vec3(0.9), band(s, uLevel - 0.35, uLevel + 0.35, fs) * step(0.5, fract(lat / 1.5)) * lane);
    }

    // The road ahead glows in the driver's colour: a soft wash with a brighter thread on the line.
    float ahead = mod(s - uCar.x, uLength);
    float g = smoothstep(3.0, 26.0, ahead) * exp(-ahead / 150.0) * uGlow;
    float off = lat - uCar.y * exp(-ahead / 60.0);
    float thread = exp(-off * off / (0.05 + fl * fl)) * 0.5;
    c += uAccent * g * onRoad * (thread + 0.075 * exp(-off * off / 9.0));
  }
  c *= 0.82 + 0.5 * clamp(dot(normalize(vN), normalize(vec3(0.35, 0.7, -0.25))) - 0.55, 0.0, 1.0);
  gl_FragColor = vec4(fogged(c, vDist), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

const MAX_PAINT = 2048

export interface Paint { r: number; g: number; b: number; a: number }
/** 0..1 each: rungs for the rival, then where the first car, the second and both begin to brake. */
export interface Marks { rungs: number; mine: number; rival: number; both: number }

export class Road {
  readonly group = new THREE.Group()
  readonly uniforms: {
    uCar: { value: THREE.Vector2 }
    uGlow: { value: number }
    uWet: { value: number }
    uPaint: { value: THREE.DataTexture }
    uPaintOn: { value: number }
    uMarks: { value: THREE.DataTexture }
    uMine: { value: THREE.Color }
    uRival: { value: THREE.Color }
    uLevel: { value: number }
  }
  constructor(track: TrackModel, shared: SharedUniforms) {
    const strip = () => {
      const t = new THREE.DataTexture(new Uint8Array(MAX_PAINT * 4), MAX_PAINT, 1)
      t.wrapS = THREE.RepeatWrapping
      t.magFilter = t.minFilter = THREE.LinearFilter
      return t
    }
    const paint = strip()
    paint.colorSpace = THREE.SRGBColorSpace
    this.uniforms = {
      uCar: { value: new THREE.Vector2() },
      uGlow: { value: 1 },
      uWet: { value: 0 },
      uPaint: { value: paint },
      uPaintOn: { value: 0 },
      uMarks: { value: strip() },
      uMine: { value: new THREE.Color() },
      uRival: { value: new THREE.Color() },
      uLevel: { value: -1 },
    }
    const mat = (pit: number) =>
      new THREE.ShaderMaterial({
        vertexShader: ROAD_VERT,
        fragmentShader: ROAD_FRAG,
        uniforms: { ...shared, ...this.uniforms, uLength: { value: track.length }, uPit: { value: pit } },
      })
    this.group.add(new THREE.Mesh(roadGeometry(track), mat(0)))
    if (track.pit) this.group.add(new THREE.Mesh(pitGeometry(track), mat(1)))
    for (const o of this.group.children) o.matrixAutoUpdate = false
  }

  /** Paint the lap by segment: sRGB colour, strength and marks, all 0..1, for a fraction of the lap. */
  paint(at: (frac: number, paint: Paint, marks: Marks) => void, mine: string, rival: string) {
    const { uPaint, uMarks, uPaintOn, uMine, uRival } = this.uniforms
    uPaintOn.value = 1
    uMine.value.set(mine)
    uRival.value.set(rival)
    const px = uPaint.value.image.data as Uint8Array
    const mx = uMarks.value.image.data as Uint8Array
    const p: Paint = { r: 0, g: 0, b: 0, a: 0 }
    const m: Marks = { rungs: 0, mine: 0, rival: 0, both: 0 }
    for (let i = 0; i < MAX_PAINT; i++) {
      at((i + 0.5) / MAX_PAINT, p, m)
      px.set([p.r * 255, p.g * 255, p.b * 255, p.a * 255], i * 4)
      mx.set([m.rungs * 255, m.mine * 255, m.rival * 255, m.both * 255], i * 4)
    }
    uPaint.value.needsUpdate = uMarks.value.needsUpdate = true
  }

  dispose() {
    this.uniforms.uPaint.value.dispose()
    this.uniforms.uMarks.value.dispose()
  }
}

/** Seven columns across: skirt, verge, road edge, centre, road edge, verge, skirt. */
function roadGeometry(m: TrackModel) {
  const COLS = 7
  const rows = m.n + 1
  const pos = new Float32Array(rows * COLS * 3)
  const nor = new Float32Array(rows * COLS * 3)
  const road = new Float32Array(rows * COLS * 4)
  const lat = [0, 0, 0, 0, 0, 0, 0]
  const drop = [0, 0, 0, 0, 0, 0, 0]
  for (let r = 0; r < rows; r++) {
    const i = r % m.n
    const rx = -Math.cos(m.yaw[i])
    const rz = Math.sin(m.yaw[i])
    const hl = m.halfL[i]
    const hr = m.halfR[i]
    const vl = m.vergeL[i]
    const vr = m.vergeR[i]
    const skirt = m.bridge[i] > 0 ? 0.02 : 1
    lat[0] = -(vl + 2.5 * skirt); lat[1] = -vl; lat[2] = -hl; lat[3] = 0; lat[4] = hr; lat[5] = vr; lat[6] = vr + 2.5 * skirt
    const fall = m.bridge[i] > 0 ? 1.1 : 6
    drop[0] = drop[6] = fall
    drop[1] = Math.max(0, vl - hl) * 0.03
    drop[5] = Math.max(0, vr - hr) * 0.03
    const sl = m.slope[i]
    const nl = Math.hypot(sl, 1)
    const fx = Math.sin(m.yaw[i])
    const fz = Math.cos(m.yaw[i])
    for (let c = 0; c < COLS; c++) {
      const v = r * COLS + c
      pos[v * 3] = m.x[i] + rx * lat[c]
      pos[v * 3 + 1] = m.y[i] - drop[c]
      pos[v * 3 + 2] = m.z[i] + rz * lat[c]
      nor[v * 3] = (-sl * fx) / nl
      nor[v * 3 + 1] = 1 / nl
      nor[v * 3 + 2] = (-sl * fz) / nl
      road[v * 4] = lat[c]
      road[v * 4 + 1] = c <= 3 ? hl : hr
      road[v * 4 + 2] = r * m.step
      road[v * 4 + 3] = c <= 2 ? m.kerbL[i] : c >= 4 ? m.kerbR[i] : 0
    }
    // The centre column carries the mean half width; edges are what the paint reads.
    road[(r * COLS + 3) * 4 + 1] = (hl + hr) / 2
  }
  return grid(rows, COLS, pos, nor, road)
}

function pitGeometry(m: TrackModel) {
  const p = m.pit!
  const COLS = 5
  const pos = new Float32Array(p.n * COLS * 3)
  const nor = new Float32Array(p.n * COLS * 3)
  const road = new Float32Array(p.n * COLS * 4)
  const w = PIT_HALF
  const lat = [0, 0, 0, 0, 0]
  for (let i = 0; i < p.n; i++) {
    const rx = -Math.cos(p.yaw[i])
    const rz = Math.sin(p.yaw[i])
    const apron = smoothstep(8, 10, Math.abs(p.lat[i]))
    const wide = 0.7 + apron * (APRON - 0.7)
    lat[1] = -w - (p.side < 0 ? wide : 0.7)
    lat[3] = w + (p.side > 0 ? wide : 0.7)
    lat[0] = lat[1] - 2
    lat[4] = lat[3] + 2
    for (let c = 0; c < COLS; c++) {
      const v = i * COLS + c
      // Under the race track where they merge, just above the verge everywhere else.
      const fromLine = Math.abs(p.lat[i] + lat[c])
      const y = p.y[i] - (0.24 + PIT_LIFT) * (1 - smoothstep(5.5, 8.5, fromLine)) - (c === 0 || c === 4 ? 5 : 0)
      pos[v * 3] = p.x[i] + rx * lat[c]
      pos[v * 3 + 1] = y
      pos[v * 3 + 2] = p.z[i] + rz * lat[c]
      nor[v * 3 + 1] = 1
      road[v * 4] = lat[c]
      road[v * 4 + 1] = w
      road[v * 4 + 2] = p.sIn + i * p.step
      road[v * 4 + 3] = lat[c] * p.side > 0 ? apron : 0
    }
  }
  return grid(p.n, COLS, pos, nor, road)
}

function grid(rows: number, cols: number, pos: Float32Array, nor: Float32Array, road: Float32Array) {
  const index = new Uint32Array((rows - 1) * (cols - 1) * 6)
  let q = 0
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c
      const b = a + cols
      // Seen from above, left to right then forwards: this order faces up.
      index.set([a, a + 1, b, a + 1, b + 1, b], q)
      q += 6
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  g.setAttribute('aRoad', new THREE.BufferAttribute(road, 4))
  g.setIndex(new THREE.BufferAttribute(index, 1))
  g.computeBoundingSphere()
  return g
}
