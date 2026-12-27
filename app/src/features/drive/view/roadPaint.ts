// The replay paints its road dark, for watching. This turns the same road into one to drive on: laid in lanes, patched and
// rubbered in, lit by the floodlights it passes under, with bright edges and kerbs, grass and gravel that are plainly not
// tarmac, and an optional line to follow. It edits the replay's shader text, so the two can never drift apart in shape;
// `__tests__` fails if a line it looks for has changed.
import * as THREE from 'three'
import { mod, clamp, smoothstep } from '../../replay/onboard/math'
import { FOG_GLSL, type Road } from '../../replay/onboard/road'
import type { TrackModel } from '../../replay/onboard/track'
import { DUSK_GLSL, type DuskUniforms } from './dusk'
import type { CoachLive, CoachPaint } from './coachLine'
import type { Identity } from './identity'
import { glslColour } from './day'
import type { LineModel } from './line'

/**
 * The coach's plan on the road. Told apart by shape as much as by colour: a thin row of small arrows = nothing to do; two
 * amber rails, spreading = get ready; one solid red bar, as wide as the pedal is deep = brake; green arrow heads, widening =
 * that much throttle. Shapes are across the road, not along it, because along it everything is a pixel high far away.
 */
const COACH_GLSL = /* glsl */ `    if (uCoach.x + uGate.x > 0.0) {
      float to = mod(s - uCar.x, uLength);
      if (to < 460.0) {
        vec4 plan = texture2D(uPlan, vec2(s / uLength, 0.5));
        float full = uCoach.y, q = abs(lat - plan.r);
        float mine = 1.0 - smoothstep(uZone.z - 8.0, uZone.z, to);
        float begun = smoothstep(uZone.x - 1.5, uZone.x + 1.5, to);
        float b = max(plan.g, 0.0);
        b = mix(b, max(b, uGate.y * (1.0 - smoothstep(uZone.y - 4.0, uZone.y + 4.0, to))) * begun * uZone.w, mine) * uCoach.z;
        float red = smoothstep(0.03, 0.12, b);
        float soon = mine * (1.0 - begun) * smoothstep(uZone.x - uCoach.w, uZone.x, to) * min(uZone.w, 1.0);
        // Where there is still throttle to give, that comes first and the warning later.
        float amber = max(smoothstep(0.0, 0.12, soon - 0.42 * plan.a), smoothstep(0.05, 0.2, -plan.g)) * full * (1.0 - red) * uCoach.z;
        float go = plan.a * (1.0 - red) * (1.0 - amber) * uCoach.z;
        float t = clamp(plan.b + uGate.z * exp(-to / 50.0), 0.0, 1.0);
        float blur = smoothstep(1.6, 5.0, fs);

        // Nothing to do.
        float wave = fract((s + q * 1.2) / 7.0);
        float dash = mix(smoothstep(0.0, 0.05, wave) * (1.0 - smoothstep(0.40, 0.47, wave)), 0.42, blur);
        float ink = band(q, -0.24, 0.24, fl) * dash * 0.62 * exp(-to / 170.0) * (1.0 - max(red, max(amber, go)));
        c = mix(c, vec3(0.42, 0.74, 0.86), ink * smoothstep(5.0, 14.0, to) * uCoach.x * onRoad);

        float seen = smoothstep(4.0, 11.0, to) * exp(-to / 420.0) * (1.0 - smoothstep(380.0, 460.0, to)) * uCoach.x * onRoad;
        // Get ready: two rails that spread to the width of what is coming.
        float at = mix(0.34, 1.12, soon), rw = 0.15 + min(fl * 0.7, 0.35);
        c = mix(c, vec3(1.0, 0.47, 0.015), band(q, at - rw, at + rw, fl) * amber * 0.92 * seen);
        // Brake: width is the pedal. Bars across it close up as the pedal goes down.
        float half2 = mix(0.55, 0.28 + 1.12 * min(b, 1.25), full);
        float gap = mix(0.40, 0.14, clamp(b, 0.0, 1.0));
        float bar = mix(1.0 - 0.72 * band(abs(fract(s / 6.0) - 0.5) * 6.0, 0.0, 3.0 * gap, fs), 1.0 - 0.72 * gap, blur);
        c = mix(c, vec3(1.10, 0.035, 0.02) * (0.86 + 0.14 * min(b, 1.3)), band(q, -half2, half2, fl) * bar * red * 0.94 * seen);
        // Go: arrow heads pointing the way out, as wide as the throttle that can be used, edged so they hold together far off.
        float gw = mix(0.55, 0.26 + 0.98 * t, full);
        float w2 = fract((s + q * 1.7) / 6.0);
        float head = mix(smoothstep(0.0, 0.05, w2) * (1.0 - smoothstep(0.46, 0.52, w2)), 0.42, blur);
        c = mix(c, vec3(0.05, 0.86, 0.22), band(q, -gw, gw, fl) * head * go * 0.92 * seen);

        // The braking point itself, right across the road.
        float mark = band(to, uZone.x - 0.45, uZone.x + 0.45, fs) * smoothstep(4.0, 11.0, to) * uGate.x * min(uZone.w, 1.0);
        c = mix(c, vec3(1.10, 0.05, 0.02), mark * 0.85 * onRoad * step(1.6, q));
      }
    }
`

const SWAPS: [string, string][] = [
  // The replay's noise repeats when seen this close: a woven pattern on the tarmac. This one does not.
  ['float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }', 'float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }'],
  [FOG_GLSL, DUSK_GLSL],
  ['uniform float uLevel;', 'uniform float uLevel; uniform sampler2D uLine; uniform sampler2D uSide; uniform vec3 uGuide; uniform sampler2D uPlan; uniform vec4 uCoach; uniform vec4 uZone; uniform vec4 uGate;'],
  // How far the road moves in one frame decides how much of the fine grain an eye could still see.
  ['float d = abs(lat);', `float d = abs(lat); vec2 ideal = texture2D(uLine, vec2(s / uLength, 0.5)).rg; vec4 near4 = texture2D(uSide, vec2(s / uLength, 0.5));
  if (uPit > 0.5) near4 = vec4(0.0, 0.0, 0.45, 0.0);
  float lamp = near4.b, crisp = 1.0 - smoothstep(0.25, 1.1, uGuide.z);`],
  ['vec3 road = vec3(0.040, 0.045, 0.055);', 'vec3 road = vec3(0.066, 0.068, 0.074);'],
  // Tarmac under the grass and grass under the tarmac are never seen: work out only what shows.
  ['road *= 1.0 + (grain - 0.5) * 0.5 * exp(-fl * 14.0) + (noise(vec2(s * 0.05, lat * 0.4)) - 0.5) * 0.35;', /* glsl */ `if (d < halfW + fl) {
  float slab = floor(lat / 3.8 + 0.5);
  float stone = noise(vec2(s * 0.83 + lat * 0.56, lat * 0.83 - s * 0.56) * 31.0);
  road *= 1.0 + (grain - 0.5) * 0.62 * exp(-fl * 10.0) + (noise(vec2(s * 0.035, slab * 5.7)) - 0.5) * 0.34 + (noise(vec2(s * 0.11, lat * 0.6)) - 0.5) * 0.22;
  road *= 1.0 + (stone - 0.45) * 0.7 * exp(-fl * 34.0) * exp(-fs * 9.0) * (0.25 + 0.75 * crisp);
  // Seams between the strips it was laid in, and the odd repair, darker and sharp-edged.
  road *= 1.0 - 0.24 * band(abs(fract(lat / 3.8) - 0.5) * 3.8, 0.0, 0.035, fl) * exp(-vDist / 70.0);
  float cut = floor(s / 19.0), mend = hash(vec2(cut, slab + 3.0));
  float inCut = step(0.90, mend) * band(abs(fract(s / 19.0) - 0.5) * 19.0, 0.0, 3.0 + 5.0 * fract(mend * 91.0), fs);
  road *= 1.0 - 0.24 * inCut * (1.0 - uPit);
  // Dust and crumbs of rubber gather where nobody drives.
  road *= 1.0 + 0.20 * smoothstep(halfW * 0.55, halfW, d) * smoothstep(1.8, 4.5, abs(lat - ideal.x));`],
  // Rubber on the racing line, not down the middle, and black streaks where cars stop hardest.
  ['road *= 1.0 - 0.34 * exp(-lat * lat / 3.2) * (1.0 - uPit);', /* glsl */ `float off1 = lat - ideal.x;
  road *= 1.0 - 0.44 * exp(-off1 * off1 / 2.6) * (1.0 - uPit);
  float tread = exp(-pow((abs(off1) - 0.78) / 0.34, 2.0));
  road *= 1.0 - 0.55 * near4.a * tread * smoothstep(0.30, 0.62, noise(vec2(s * 0.05, lat * 5.0)));
  }`],
  ['road *= 0.86 + 0.5 * pow(0.5 + 0.5 * cos(s * 6.28318 / 48.0), 2.0) * exp(-vDist / 420.0);', ''],
  ['float sheen = pow(1.0 - clamp(eye.y, 0.0, 1.0), 9.0) * (0.75 + 0.5 * noise(vec2(s * 0.12, lat * 0.7)));', 'float sheen = pow(1.0 - clamp(eye.y, 0.0, 1.0), 11.0);'],
  // Dry, but seen at a low angle a road still picks up some of the sky.
  ['road = mix(road, road * 0.62 + (uFog * 3.2 + uAccent * 0.02) * sheen, uWet);', 'vec3 sky = horizonAt(normalize(-eye.xz)); road += sky * sheen * (0.20 + 0.18 * grain);'],
  ['vec3 grass = vec3(0.0075, 0.0125, 0.0115) * (1.0 + (noise(vec2(s * 0.5, lat * 2.2)) - 0.5) * 0.7 * detail);', /* glsl */ `vec3 grass = vec3(0.0);
  if (d > halfW - fl) {
  float field = noise(vec2(s * 0.07, lat * 0.22)), tuft = noise(vec2(s * 3.1, lat * 4.3)), tuft2 = noise(vec2(s * 0.9, lat * 1.3));
  grass = mix(vec3(0.040, 0.058, 0.030), vec3(0.078, 0.080, 0.042), smoothstep(0.35, 0.85, field));
  grass *= 1.0 + (tuft - 0.5) * 0.95 * exp(-fl * 7.0) * exp(-fs * 2.0) * (0.35 + 0.65 * crisp) + (tuft2 - 0.5) * 0.62 * exp(-fs * 0.8);`],
  // Mown in bands, which go by like the rungs of a ladder.
  ['grass *= 1.0 + 0.35 * step(0.5, fract(s / 24.0)) * exp(-vDist / 260.0);', /* glsl */ `grass *= 0.88 + 0.30 * smoothstep(-0.5, 0.5, (abs(fract(s / 16.0) - 0.5) - 0.25) / max(fs / 16.0, 0.01)) * exp(-vDist / 300.0);
  float past = d - halfW - 1.35 * vRoad.w;
  float pit1 = lat < 0.0 ? near4.r : near4.g;
  float ragged = (tuft2 - 0.5) * 0.7;
  // Worn earth against the tarmac, then grass, then on the outside of slow bends a bed of gravel, raked along.
  grass = mix(grass, vec3(0.105, 0.088, 0.064) * (0.75 + 0.5 * tuft), (1.0 - smoothstep(0.25, 0.75, past + ragged * 0.7)) * 0.75);
  float bed = pit1 * smoothstep(1.9, 2.3, past + ragged * 0.5);
  float pebble = noise(vec2(s, lat) * 15.0);
  vec3 gravel = vec3(0.225, 0.196, 0.152) * (0.86 + (pebble - 0.5) * 0.9 * exp(-fl * 16.0) * exp(-fs * 5.0) * (0.3 + 0.7 * crisp) + 0.16 * sin(lat * 9.0) * exp(-fl * 9.0) + (tuft2 - 0.5) * 0.18);
  grass = mix(grass, gravel, smoothstep(0.35, 0.65, bed));
  }`],
  ['vec3 kerbCol = mix(vec3(0.42, 0.45, 0.48), uAccent * 0.4 + 0.01, stripe);', /* glsl */ `vec3 kerbCol = mix(vec3(0.74, 0.75, 0.76), vec3(0.66, 0.022, 0.018), stripe);
  // A rounded, ribbed block with rubber along its road side, not a flat stripe.
  float over = clamp((d - edge) / max(kw, 0.2), 0.0, 1.0);
  kerbCol *= 0.74 + 0.36 * sin(over * 2.6 + 0.35);
  kerbCol *= 1.0 - 0.22 * smoothstep(0.15, 0.5, abs(fract(s / 0.4) - 0.5)) * (1.0 - smoothstep(0.10, 0.35, fs)) * crisp;
  kerbCol *= 1.0 - 0.38 * (1.0 - smoothstep(0.0, 0.45, over)) * noise(vec2(s * 0.8, lat * 3.0));`],
  // Edge lines: wider, and far off never thinner than a pixel.
  ['float lw = 0.17 + min(fl * 0.55, 0.22);', 'float lw = 0.20 + min(fl * 0.9, 0.55);'],
  ['vec3(0.62, 0.66, 0.7), line * (uPit > 0.5 ? 0.55 : 0.92)', 'vec3(0.86, 0.88, 0.90) * (0.86 + 0.14 * grain), line * (uPit > 0.5 ? 0.5 : 0.96)'],
  ['    // The road ahead glows in the driver\'s colour', /* glsl */ `    // The guide: a row of arrows on the racing line. Pale = keep going, red and solid = you must be braking by now.
    if (uGuide.x > 0.0) {
      float to = mod(s - uCar.x, uLength);
      float need = max(uGuide.y * uGuide.y - ideal.y * ideal.y, 0.0) / (2.0 * max(to, 6.0));
      float stop = smoothstep(9.0, 26.0, need);
      float across = abs(lat - ideal.x);
      float wave = fract((s + across * 0.9) / 5.0);
      float arrow = smoothstep(0.0, 0.05, wave) * (1.0 - smoothstep(0.42, 0.5, wave));
      arrow = mix(arrow, 0.45, smoothstep(1.5, 4.4, fs));
      arrow = mix(arrow, 1.0, stop * 0.75);
      float show = band(across, -0.46, 0.46, fl) * arrow * smoothstep(5.0, 14.0, to) * exp(-to / 200.0) * step(to, uLength * 0.5);
      c = mix(c, mix(vec3(0.34, 0.74, 0.82), vec3(1.05, 0.06, 0.03), stop), show * uGuide.x * 0.86 * onRoad);
    }

${COACH_GLSL}
    // The road ahead glows in the driver's colour`],
  // Floodlight in pools, warm sky between them.
  ['  c *= 0.82 + 0.5 * clamp(dot(normalize(vN), normalize(vec3(0.35, 0.7, -0.25))) - 0.55, 0.0, 1.0);', '  c *= vec3(0.80, 0.79, 0.86) + vec3(0.62, 0.60, 0.53) * lamp;'],
]

const from = (start: string) => SWAPS.find(([f]) => f.startsWith(start))![1]

type Paved = NonNullable<Identity['verge']>

/**
 * A street circuit: between road and wall the same tarmac, unrubbered, then a kerbstone and a paving slab at the foot of the
 * wall; stone beyond it. The wall's distance comes in the two channels other circuits use for gravel. Applied after SWAPS.
 */
export function pavedSwaps(p: Paved): [string, string][] {
  // Albedo a little under the colour asked for: the sun gives more than one.
  const c = (hex: string) => glslColour(hex, 0.8)
  const spans = (p.brick?.spans ?? []).map((q) => {
    const along = q.from <= q.to ? `(s > ${q.from.toFixed(1)} && s < ${q.to.toFixed(1)})` : `(s > ${q.from.toFixed(1)} || s < ${q.to.toFixed(1)})`
    return q.side === 'both' ? along : `(lat ${q.side === 'L' ? '<' : '>'} 0.0 && ${along})`
  })
  const brick = !p.brick || !spans.length ? '' : /* glsl */ `
    if (${spans.join(' || ')}) {
      vec2 bq = vec2(s / 0.22 + 0.5 * mod(floor(lat / 0.11), 2.0), lat / 0.11);
      vec2 be = abs(fract(bq) - 0.5), bw = max(fwidth(bq), 1e-4);
      float joint = max(smoothstep(0.47 - bw.x, 0.47, be.x), smoothstep(0.42 - bw.y, 0.42, be.y)) * (1.0 - smoothstep(15.0, 25.0, vDist));
      grass = ${c(p.brick.colour)} * (1.0 + (hash(floor(bq)) - 0.5) * 0.45 * (1.0 - smoothstep(15.0, 25.0, vDist))) * (1.0 - 0.35 * joint);
    }`
  return [
    [from('vec3 grass = '), /* glsl */ `vec3 grass = vec3(0.0);
  if (d > halfW - fl) {
    float wall = uPit > 0.5 ? 99.0 : (lat < 0.0 ? near4.r : near4.g) * 20.0;
    float speck = noise(vec2(s * 0.9, lat * 13.0)) - 0.5;
    grass = ${c(p.asphalt)} * (1.0 + speck * 0.4 * exp(-fl * 12.0) + (noise(vec2(s * 0.07, lat * 0.9)) - 0.5) * 0.18);
    float slabJoint = (1.0 - band(abs(fract(s / 2.0) - 0.5) * 2.0, 0.0, 0.98, fs)) * exp(-vDist / 90.0);
    float stoneJoint = (1.0 - band(abs(fract(s) - 0.5), 0.0, 0.49, fs)) * exp(-vDist / 90.0);
    vec3 kerbstone = ${c(p.kerbstone)} * (1.0 - 0.45 * stoneJoint);
    vec3 slab = ${c(p.slab)} * (1.0 - 0.4 * slabJoint) * (1.0 + speck * 0.2 * exp(-fl * 12.0));
    float toWall = wall - d;
    grass = mix(grass, kerbstone, 1.0 - smoothstep(${(2 * p.foot).toFixed(2)} - fl * 0.5, ${(2 * p.foot).toFixed(2)} + fl * 0.5, toWall));
    grass = mix(grass, slab, 1.0 - smoothstep(${p.foot.toFixed(2)} - fl * 0.5, ${p.foot.toFixed(2)} + fl * 0.5, toWall));${brick}
    grass = mix(grass, ${c(p.skirt)} * (0.9 + 0.2 * noise(vec2(s * 0.6, lat * 2.0))), 1.0 - smoothstep(-fl * 0.5, fl * 0.5, toWall));`],
    [from('grass *= 1.0 + 0.35'), '}'],
  ]
}

/** Returns the new text, and any line that was not found. */
export function driveShader(src: string, paved?: Paved): { text: string; missing: string[] } {
  const missing: string[] = []
  let text = src
  for (const [from, to] of paved ? [...SWAPS, ...pavedSwaps(paved)] : SWAPS) {
    if (!text.includes(from)) missing.push(from)
    // A function, so `$` in a replacement means nothing special.
    text = text.replace(from, () => to)
  }
  return { text, missing }
}

const W = 2048

/** One row of numbers per metre or so of lap, for the shaders to read. */
function strip(m: TrackModel, at: (i: number, c: number) => number): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint16Array(W * 4), W, 1, THREE.RGBAFormat, THREE.HalfFloatType)
  t.wrapS = THREE.RepeatWrapping
  t.magFilter = t.minFilter = THREE.LinearFilter
  fill(t, m, at)
  return t
}

function fill(t: THREE.DataTexture, m: TrackModel, at: (i: number, c: number) => number) {
  const data = t.image.data as unknown as Uint16Array
  for (let i = 0; i < W; i++) {
    const u = ((i + 0.5) / W) * m.n
    const a = Math.floor(u) % m.n
    const b = mod(a + 1, m.n)
    const f = clamp(u - Math.floor(u), 0, 1)
    for (let c = 0; c < 4; c++) data[i * 4 + c] = THREE.DataUtils.toHalfFloat(at(a, c) * (1 - f) + at(b, c) * f)
  }
  t.needsUpdate = true
}

/** Red, green: gravel on the left and right. Blue: floodlight. Alpha: how hard cars brake here. */
export function sideStrip(m: TrackModel, line: LineModel, gravelL: Float32Array, gravelR: Float32Array, lamp: Float32Array) {
  const brake = new Float32Array(m.n)
  for (const z of line.zones) {
    const end = z.turnIn > z.from ? z.turnIn + 15 : z.turnIn + m.length + 15
    for (let s = z.from - 20; s < end; s += m.step) {
      const i = Math.round(mod(s, m.length) / m.step) % m.n
      brake[i] = Math.max(brake[i], clamp(z.drop / 45, 0, 1) * smoothstep(z.from - 20, z.from + 15, s) * smoothstep(end, end - 30, s))
    }
  }
  const all = [gravelL, gravelR, lamp, brake]
  return strip(m, (i, c) => all[c][i])
}

export class RoadPaint {
  /** x = strength of the guide, y = the car's speed, z = metres the road moves in a frame. */
  private readonly guide = { value: new THREE.Vector3(0, 0, 0) }
  private readonly tex: THREE.DataTexture
  /** Line, brake or lift, throttle, way out. */
  private readonly plan: THREE.DataTexture
  private readonly coach = {
    /** Strength of the line, full or light, how much of it is advice, metres of amber. */
    uCoach: { value: new THREE.Vector4() },
    /** Metres ahead: brake here, the plan takes over here, the corner ends here; strength. */
    uZone: { value: new THREE.Vector4() },
    /** Strength of the bar across the road, hardest pedal, extra throttle. */
    uGate: { value: new THREE.Vector4() },
  }

  constructor(road: Road, private readonly m: TrackModel, line: LineModel, u: DuskUniforms, private readonly side: THREE.DataTexture, paved?: Paved) {
    this.tex = strip(m, (i, c) => (c === 0 ? line.lat[i] : c === 1 ? line.v[i] : 0))
    this.plan = strip(m, () => 0)
    for (const o of road.group.children) {
      const mat = (o as THREE.Mesh).material as THREE.ShaderMaterial
      const { text, missing } = driveShader(mat.fragmentShader, paved)
      if (missing.length) console.warn('The road shader has changed; some of the driving paint is missing', missing)
      mat.fragmentShader = text
      Object.assign(mat.uniforms, u)
      mat.uniforms.uLine = { value: this.tex }
      mat.uniforms.uSide = { value: side }
      mat.uniforms.uGuide = this.guide
      mat.uniforms.uPlan = { value: this.plan }
      Object.assign(mat.uniforms, this.coach)
      mat.needsUpdate = true
    }
    road.uniforms.uGlow.value = 0
  }

  set(guide: number, speed: number) {
    this.guide.value.set(guide, speed, speed / 60)
  }

  setPlan(p: CoachPaint) {
    const all = [p.lat, p.slow, p.power, p.exit]
    fill(this.plan, this.m, (i, c) => all[c][i])
  }

  /** `line`: how much of the painted line to show; `marks`: of the bar where to brake; `full`: 1 = say how much, 0 = only when. */
  setCoach(l: CoachLive | null, line: number, marks: number, full: number) {
    const { uCoach, uZone, uGate } = this.coach
    if (!l) {
      uCoach.value.set(0, 0, 0, 1)
      uGate.value.set(0, 0, 0, 0)
      return
    }
    uCoach.value.set(line, full, l.on, Math.max(1, l.lead))
    uZone.value.set(l.from, l.planned, l.corner ? l.end : -1, l.gain)
    uGate.value.set(l.corner ? marks : 0, l.peak, l.boost, 0)
  }

  dispose() {
    this.plan.dispose()
    this.tex.dispose()
    this.side.dispose()
  }
}
