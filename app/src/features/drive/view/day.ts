// Afternoon sun, for a circuit that asks for it. The same uniforms and the same three functions as dusk.ts, so a material
// built for dusk is put into daylight by swapping that block of text and a few lines of its own. Only a circuit with
// `light: 'day'` ever reaches any of this: every other one keeps its shader text as it was.
import * as THREE from 'three'
import { FOG_GLSL } from '../../replay/onboard/road'
import { DUSK_GLSL, NOISE_GLSL, type DuskUniforms } from './dusk'
import type { DayLight, Identity } from './identity'
import type { Shade } from './shade'
import { INSIDE, REACH_IN, type Tunnel } from './tunnel'

export type Rgb = [number, number, number]

/** The coach's paint in daylight, linear, and the near-black edge under every shape: red alone is lost on sunlit tarmac. */
export const DAY_PAINT: Record<'red' | 'amber' | 'green' | 'guide', Rgb> = {
  red: [1.25, 0.03, 0.02],
  amber: [1.25, 0.6, 0.02],
  green: [0.05, 1.05, 0.22],
  guide: [0.55, 1.0, 1.15],
}
export const DAY_EDGE: Rgb = [0.006, 0.008, 0.01]
/** Of the tarmac, before the light: comes out near #626365 in the sun. */
export const DAY_ROAD = 0.124

/** What the renderer's tone curve (three.js, neutral) makes of a linear colour. */
export function onScreen([r, g, b]: Rgb, exposure = 1): Rgb {
  const c: Rgb = [r * exposure, g * exposure, b * exposure]
  const x = Math.min(...c)
  const offset = x < 0.08 ? x - 6.25 * x * x : 0.04
  for (let i = 0; i < 3; i++) c[i] -= offset
  const peak = Math.max(...c)
  const start = 0.8 - 0.04
  if (peak < start) return c
  const d = 1 - start
  const top = 1 - (d * d) / (peak + d - start)
  const grey = 1 - 1 / (0.15 * (peak - top) + 1)
  return c.map((v) => ((v * top) / peak) * (1 - grey) + top * grey) as Rgb
}

/** WCAG's ratio between two colours as drawn. */
export function contrast(a: Rgb, b: Rgb): number {
  const l = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05
  return Math.max(l(a), l(b)) / Math.min(l(a), l(b))
}

/** The light on a surface facing `n`, as dayGlsl's `daylight` has it. */
export function dayLightOn(day: DayLight, n: Rgb): Rgb {
  const sun = sunDirection(day)
  const d = Math.max(0, n[0] * sun.x + n[1] * sun.y + n[2] * sun.z)
  const bounce = Math.max(-n[1] + 0.3, 0)
  return [0, 1, 2].map((i) => day.sunColour[i] * d + day.skyColour[i] * (0.62 + 0.38 * n[1]) + [0.1, 0.09, 0.07][i] * bounce) as Rgb
}

export function sunDirection(day: DayLight): THREE.Vector3 {
  const yaw = THREE.MathUtils.degToRad(day.sun.yaw)
  const up = THREE.MathUtils.degToRad(day.sun.up)
  return new THREE.Vector3(Math.sin(yaw) * Math.cos(up), Math.sin(up), Math.cos(yaw) * Math.cos(up))
}

const vec = (c: readonly number[]) => `vec3(${c.map((v) => v.toFixed(4)).join(', ')})`
const linear = (hex: string) => new THREE.Color(hex).toArray() as Rgb

/** An sRGB hex colour as a linear vec3, times `gain`. */
export const glslColour = (hex: string, gain = 1) => vec(linear(hex).map((v) => v * gain))

/** The linear value that the tone curve shows as this hex. For things that are not lit: the sky, the haze. */
export const shown = (hex: string): Rgb => {
  const want = linear(hex)
  const low = Math.min(...want)
  const offset = low >= 0.04 ? 0.04 : Math.sqrt(low / 6.25) - low
  return want.map((v) => v + offset) as Rgb
}

export function dayGlsl(day: DayLight, tunnels: Tunnel[] = []): string {
  const under = tunnels.map((t) => `  k = max(k, smoothstep(${t.from.toFixed(1)}, ${(t.from + REACH_IN).toFixed(1)}, s) * (1.0 - smoothstep(${(t.to - REACH_IN).toFixed(1)}, ${t.to.toFixed(1)}, s)));`).join('\n')
  return /* glsl */ `
uniform vec3 uFog; uniform float uFogK; uniform vec3 uSun; uniform mat3 uEye;
// Haze has one colour all round.
vec3 horizonAt(vec2 h) { return ${vec(shown(day.horizon))}; }
vec3 fogged(vec3 c, float d) {
  vec3 e = uEye * vec3(gl_FragCoord.xy, 1.0);
  float f = d * uFogK;
  return mix(horizonAt(normalize(e.xz)), c, exp(-f * (0.62 + f)));
}
// The sun, a blue sky from above, and what the pale ground throws back up.
vec3 daylight(vec3 n) {
  return ${vec(day.sunColour)} * max(dot(n, uSun), 0.0) + ${vec(day.skyColour)} * (0.62 + 0.38 * n.y) + vec3(0.10, 0.09, 0.07) * max(-n.y + 0.3, 0.0);
}
// 0 in the open, 1 where only the tunnel's lamps light.
float underground(float s) {
  float k = 0.0;
${under}
  return k;
}
vec3 streetLight(float s, vec3 n) { return mix(daylight(n), ${vec(INSIDE)}, underground(s)); }
`
}

/** Point the shared uniforms at the sun. */
export function dayUniforms(u: DuskUniforms, day: DayLight): DuskUniforms {
  u.uSun.value.copy(sunDirection(day))
  u.uFogK.value = day.fogK
  u.uFog.value.set(day.horizon)
  // White enamel along the top of the walls, not a lamp.
  u.uStatus.value.setRGB(0.62, 0.63, 0.64)
  return u
}

/** What the paint reflects: a blue dome, pale ground, one bright patch where the sun is. */
export function dayRig(day: DayLight): THREE.Scene {
  const s = new THREE.Scene()
  s.background = new THREE.Color(day.middle)
  const plane = (w: number, h: number, at: THREE.Vector3, colour: THREE.Color) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide }))
    m.position.copy(at)
    m.lookAt(0, 0, 0)
    s.add(m)
  }
  plane(60, 60, new THREE.Vector3(0, -6, 0), new THREE.Color(0.3, 0.28, 0.24))
  plane(30, 30, new THREE.Vector3(0, 12, 0), new THREE.Color(day.zenith))
  plane(2.6, 2.6, sunDirection(day).multiplyScalar(9), new THREE.Color(9, 8.6, 7.8))
  // A band of pale horizon, which is what draws a line along the bodywork.
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) plane(22, 2.4, new THREE.Vector3(x * 10, 0.6, z * 10), new THREE.Color(day.horizon).multiplyScalar(1.4))
  return s
}

/** What a circuit adds to the day besides its light. */
export interface DayExtras {
  shade?: Shade
  kerbRed?: { from: number; to: number }
  rock?: Identity['rock']
  sky?: Identity['sky']
}

/** A mountain on one side of the sky and a flat sea horizon on the other. */
function horizons(sky: Identity['sky']): string {
  if (!sky) return ''
  const rad = (d: number) => ((d * Math.PI) / 180).toFixed(4)
  const { mountain: mt, sea } = sky
  return /* glsl */ `
      float yaw = atan(d.x, d.z);
      // The sea: a ruled line, and no hills.
      float offSea = abs(mod(yaw - (${rad(sea.yaw)}) + 9.4248, 6.2832) - 3.1416);
      float open = 1.0 - smoothstep(${rad(sea.half * 0.85)}, ${rad(sea.half)}, offSea);
      c = mix(c, mix(${vec(shown(sea.colour))}, hor, smoothstep(-0.04, 0.0, h) * 0.45), open * smoothstep(e, -e, h));
      if (open > 0.0 && h > 0.0) c = mix(c, hor, open * smoothstep(0.075, 0.0, h));
      float offMt = abs(mod(yaw - (${rad(mt.yaw)}) + 9.4248, 6.2832) - 3.1416);
      float there = 1.0 - smoothstep(${rad(mt.half * 0.55)}, ${rad(mt.half)}, offMt);
      float ridge = there * sin(mix(${rad(mt.low)}, ${rad(mt.high)}, noise(hz * 4.0 + 2.0))) + (noise(hz * 17.0) - 0.5) * 0.022 * there;
      vec3 rock = mix(${vec(shown(mt.colour))}, ${vec(shown(mt.foot))}, smoothstep(0.62, 0.2, h / max(ridge, 0.001) + (noise(hz * 40.0 + h * 90.0) - 0.5) * 0.5));
      // Bare limestone near the top.
      rock = mix(rock, ${vec(shown('#a5a9a6'))}, smoothstep(0.62, 0.75, noise(vec2(yaw * 30.0, h * 70.0))) * smoothstep(0.55, 0.9, h / max(ridge, 0.001)) * 0.7);
      c = mix(c, rock, smoothstep(ridge + e, ridge - e, h) * step(0.004, ridge) * step(-0.004, h));`
}

function skyShader(day: DayLight, sky?: Identity['sky']): string {
  return /* glsl */ `
    varying vec3 vD; uniform float uSeed;
    ${dayGlsl(day)}
    ${NOISE_GLSL}
    float fbm(vec2 p) { return noise(p) * 0.52 + noise(p * 2.1 + 7.3) * 0.27 + noise(p * 4.3 + 1.7) * 0.14 + noise(p * 9.1 + 3.1) * 0.07; }
    void main() {
      vec3 d = normalize(vD);
      vec2 hz = normalize(d.xz + 1e-5);
      float h = d.y, up = max(h, 0.0);
      vec3 hor = horizonAt(hz);
      vec3 c = mix(hor, ${vec(shown(day.middle))}, smoothstep(0.0, 0.16, up));
      c = mix(c, ${vec(shown(day.zenith))}, smoothstep(0.12, 0.65, up));
      // A few thin white clouds.
      if (h > 0.02) {
        vec2 p = d.xz / (h + 0.14) * vec2(0.9, 1.6) + uSeed;
        c = mix(c, vec3(0.80, 0.82, 0.85), smoothstep(0.52, 0.80, fbm(p)) * smoothstep(0.02, 0.14, h) * 0.3);
      }
      // Two lines of hills in the haze, the nearer one wooded.
      float e = max(fwidth(h), 1e-4);
      float farHill = 0.020 + 0.040 * noise(hz * 3.1 + uSeed) + 0.012 * noise(hz * 11.0);
      c = mix(c, ${vec(shown('#879dad'))}, smoothstep(farHill + e, farHill - e, h));
      float wood = 0.005 + 0.020 * noise(hz * 5.3 - uSeed) + 0.0035 * noise(hz * 95.0) + 0.0018 * noise(hz * 260.0);
      // Below the horizon it is land in the haze, not a pale band under the hills.
      vec3 low = mix(mix(hor, ${vec(shown('#8b8f86'))}, 0.75), ${vec(shown('#61737a'))}, smoothstep(-0.03, 0.012, h));
      c = mix(c, low, smoothstep(wood + e, wood - e, h));
${horizons(sky)}
      c += (hash(gl_FragCoord.xy * 0.37) - 0.5) / 420.0; // hides banding
      gl_FragColor = vec4(max(c, 0.0), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
}

type Swap = [from: string, to: string]
/** `marker` is text only that shader has. */
interface Change { name: string; marker: string; fragment?: Swap[]; vertex?: Swap[]; whole?: string }

/** The coach's shapes, each with a dark edge under it, 0.14 m wide and never thinner than a pixel and a half. */
function roadSwaps(day: DayLight, more: DayExtras): Swap[] {
  const k = more.kerbRed
  // Solid red with white ends, where a circuit paints one kerb so.
  const paint = k ? `\n  float solid = step(${k.from.toFixed(1)}, s) * step(s, ${k.to.toFixed(1)});
  float ends = 1.0 - step(${(k.from + 5).toFixed(1)}, s) * step(s, ${(k.to - 5).toFixed(1)});
  kerbCol = mix(kerbCol, mix(vec3(0.54, 0.035, 0.030), vec3(0.56, 0.57, 0.58), ends), solid);` : ''
  const { red, amber, green, guide } = DAY_PAINT
  const dark = vec(DAY_EDGE)
  const under = (cover: string) => `c = mix(c, ${dark}, ${cover});\n        `
  return [
    ['vec3 road = vec3(0.066, 0.068, 0.074);', `vec3 road = ${vec([DAY_ROAD, DAY_ROAD, DAY_ROAD])};`],
    // The bright horizon seen at a grazing angle would bleach the far road.
    ['vec3 sky = horizonAt(normalize(-eye.xz)); road += sky * sheen * (0.20 + 0.18 * grain);', 'road += horizonAt(normalize(-eye.xz)) * sheen * 0.02 * (1.0 - underground(s));'],
    // The sun goes on the road before any advice is painted, so that paint keeps one brightness wherever it lies.
    ['uniform sampler2D uPlan', 'uniform sampler2D uShade; uniform float uShadeLength; uniform sampler2D uPlan'],
    ['    // The guide: a row of arrows', `    float sunny = uPit > 0.5 ? 1.0 : texture2D(uShade, vec2((lat + 12.0) / 24.0, s / uShadeLength)).r;
    vec3 nn = normalize(vN);
    c *= mix(daylight(nn) - ${vec(day.sunColour)} * max(dot(nn, uSun), 0.0) * (1.0 - sunny), ${vec(INSIDE)}, underground(s));\n    float edgeQ = max(0.14, 1.5 * fl), edgeS = max(0.14, 1.5 * fs);\n\n    // The guide: a row of arrows`],
    ['  c *= vec3(0.80, 0.79, 0.86) + vec3(0.62, 0.60, 0.53) * lamp;', ''],
    ['gl_FragColor = vec4(fogged(c, vDist), 1.0);', 'gl_FragColor = vec4(fogged(c, vDist * (1.0 - 0.6 * underground(s))), 1.0);'],
    ['vec3 kerbCol = mix(vec3(0.74, 0.75, 0.76), vec3(0.66, 0.022, 0.018), stripe);', 'vec3 kerbCol = mix(vec3(0.56, 0.57, 0.58), vec3(0.54, 0.035, 0.030), stripe);' + paint],
    ['vec3(0.86, 0.88, 0.90) * (0.86 + 0.14 * grain)', 'vec3(0.62, 0.63, 0.66) * (0.93 + 0.07 * grain)'],
    // The old guide arrows.
    ['c = mix(c, mix(vec3(0.34, 0.74, 0.82), vec3(1.05, 0.06, 0.03), stop), show * uGuide.x * 0.86 * onRoad);',
      `float fat = mix(max(smoothstep(0.0, 0.02, fract((s + across * 0.9 + edgeS) / 5.0)) * (1.0 - smoothstep(0.50 + 0.4 * edgeS, 0.54 + 0.4 * edgeS, fract((s + across * 0.9 + edgeS) / 5.0))), stop), 1.0, smoothstep(1.5, 4.4, fs));
      ${under('band(across, -0.46 - edgeQ, 0.46 + edgeQ, fl) * fat * smoothstep(5.0, 14.0, to) * exp(-to / 200.0) * step(to, uLength * 0.5) * uGuide.x * 0.9 * onRoad')}c = mix(c, mix(${vec(guide)}, ${vec(red)}, stop), show * uGuide.x * 0.95 * onRoad);`],
    // Nothing to do.
    ['c = mix(c, vec3(0.42, 0.74, 0.86), ink * smoothstep(5.0, 14.0, to) * uCoach.x * onRoad);',
      `float quiet = 1.0 - max(red, max(amber, go));
        float w1 = fract((s + q * 1.2 + edgeS) / 7.0);
        float fat = mix(smoothstep(0.0, 0.02, w1) * (1.0 - smoothstep(0.46 + edgeS / 3.5, 0.50 + edgeS / 3.5, w1)), 0.8, blur);
        ${under('band(q, -0.24 - edgeQ, 0.24 + edgeQ, fl) * fat * 0.85 * exp(-to / 220.0) * quiet * smoothstep(5.0, 14.0, to) * uCoach.x * onRoad')}c = mix(c, ${vec(guide)}, min(ink * 1.5, 1.0) * smoothstep(5.0, 14.0, to) * uCoach.x * onRoad);`],
    // Get ready.
    ['c = mix(c, vec3(1.0, 0.47, 0.015), band(q, at - rw, at + rw, fl) * amber * 0.92 * seen);',
      `${under('band(q, at - rw - edgeQ, at + rw + edgeQ, fl) * amber * 0.92 * seen')}c = mix(c, ${vec(amber)}, band(q, at - rw, at + rw, fl) * amber * 0.95 * seen);`],
    // Brake: the dark bed shows between the bars too.
    ['c = mix(c, vec3(1.10, 0.035, 0.02) * (0.86 + 0.14 * min(b, 1.3)), band(q, -half2, half2, fl) * bar * red * 0.94 * seen);',
      `${under('band(q, -half2 - edgeQ, half2 + edgeQ, fl) * red * 0.94 * seen')}c = mix(c, ${vec(red)} * (0.90 + 0.10 * min(b, 1.3)), band(q, -half2, half2, fl) * bar * red * 0.96 * seen);`],
    // Go.
    ['c = mix(c, vec3(0.05, 0.86, 0.22), band(q, -gw, gw, fl) * head * go * 0.92 * seen);',
      `float w3 = fract((s + q * 1.7 + edgeS) / 6.0);
        float fat2 = mix(smoothstep(0.0, 0.02, w3) * (1.0 - smoothstep(0.49 + edgeS / 3.0, 0.53 + edgeS / 3.0, w3)), 0.8, blur);
        ${under('band(q, -gw - edgeQ, gw + edgeQ, fl) * fat2 * go * 0.92 * seen')}c = mix(c, ${vec(green)}, band(q, -gw, gw, fl) * head * go * 0.95 * seen);`],
    // The braking point.
    ['c = mix(c, vec3(1.10, 0.05, 0.02), mark * 0.85 * onRoad * step(1.6, q));',
      `${under('band(to, uZone.x - 0.45 - edgeS, uZone.x + 0.45 + edgeS, fs) * smoothstep(4.0, 11.0, to) * uGate.x * min(uZone.w, 1.0) * onRoad * step(1.6 - edgeQ, q)')}c = mix(c, ${vec(red)}, mark * 0.95 * onRoad * step(1.6, q));`],
  ]
}

/** The rock is wooded, with bare grey stone on its steepest parts. */
function rockPaint(r: Identity['rock']): string {
  if (!r) return ''
  const n = Math.hypot(...r.axis)
  const [ax, az] = [r.axis[0] / n, r.axis[1] / n]
  return `
        vec2 rk = vP.xz - vec2(${r.x.toFixed(1)}, ${r.z.toFixed(1)});
        float edge = length(vec2(dot(rk, vec2(${ax.toFixed(4)}, ${az.toFixed(4)})) / ${r.rx.toFixed(1)}, dot(rk, vec2(${az.toFixed(4)}, ${(-ax).toFixed(4)})) / ${r.rz.toFixed(1)}));
        vec3 woods = ${glslColour(r.wood)} * (0.6 + 0.8 * noise(vP.xz / 5.0));
        woods = mix(woods, ${glslColour(r.stone, 0.8)}, smoothstep(0.52, 0.66, noise(vec2(vP.x / 17.0 + vP.z / 23.0, vP.y / 7.0))) * smoothstep(0.5, 0.75, edge));
        c = mix(c, woods, 1.0 - smoothstep(1.0, 1.08, edge));`
}

function changes(day: DayLight, more: DayExtras): Change[] {
  return [
    { name: 'road', marker: 'uniform sampler2D uPlan', fragment: roadSwaps(day, more) },
    {
      name: 'walls', marker: 'float band1',
      vertex: [['varying vec3 vAt;', 'attribute float aLat; varying float vLat; varying vec3 vAt; varying vec3 vP;'], ['vAt = aAt;', 'vAt = aAt; vP = position; vLat = aLat;']],
      fragment: [
        ['varying vec3 vAt;', 'varying float vLat; varying vec3 vAt; varying vec3 vP; uniform sampler2D uShade; uniform float uShadeLength;'],
        ['c *= (0.55 + 0.45 * smoothstep(-0.1, 0.5, h)) * (0.62 + 0.95 * lamp);', `vec3 n = normalize(cross(dFdx(vP), dFdy(vP)));
        if (dot(n, cameraPosition - vP) < 0.0) n = -n;
        float sunny = texture2D(uShade, vec2((vLat + 12.0) / 24.0, s / uShadeLength)).r;
        vec3 lit = mix(daylight(n) - ${vec(day.sunColour)} * max(dot(n, uSun), 0.0) * (1.0 - sunny) + 0.22, streetLight(s, n), underground(s));
        c *= (0.66 + 0.34 * smoothstep(-0.1, 0.5, h)) * lit;`],
        ['vec3(0.52, 0.54, 0.56), chev)', 'vec3(0.66, 0.67, 0.68), chev)'],
        ['mix(uStatus, uFlash.rgb * 1.9, min(wave * 1.3, 1.0))', 'mix(uStatus * lit, uFlash.rgb * 2.6, min(wave * 1.3, 1.0))'],
      ],
    },
    // Wire against a bright sky needs more cover than against a dark one.
    { name: 'fence', marker: 'float wire(', fragment: [['vec3(0.13, 0.14, 0.155)', vec(shown('#8d9396'))], ['a * exp(-vDist / 420.0)', 'min(a * 1.5, 1.0) * exp(-vDist / 420.0)']] },
    { name: 'signs', marker: 'gl_FrontFacing ? 1.12', fragment: [['gl_FrontFacing ? 1.12', 'gl_FrontFacing ? 0.83']] },
    {
      name: 'marks', marker: 'Fills from the ground up',
      fragment: [
        ['float body = 1.0 - smoothstep(0.80 - fx, 0.80 + fx, x);', 'float body = 1.0 - smoothstep(0.70 - fx, 0.70 + fx, x);'],
        ['rim = 0.42;', 'rim = 0.85;'],
        ['rim = 0.62 * (1.0 - smoothstep(0.10, 0.10 + 2.0 * e, k));', 'rim = 0.9 * (1.0 - smoothstep(0.15, 0.15 + 2.0 * e, k));'],
      ],
    },
    {
      name: 'kit', marker: 'Rows of people',
      fragment: [
        ['vec3(2.2, 2.3, 2.6) * pop', 'vec3(0.0) * pop'],
        ['c = mix(vec3(0.030, 0.038, 0.055), vec3(0.50, 0.33, 0.16), step(0.45, pane) * (0.55 + 0.45 * pane)) * (0.45 + 0.35 * vU.y);', 'c = mix(vec3(0.045, 0.065, 0.095), vec3(0.17, 0.23, 0.31), step(0.45, pane) * pane);'],
      ],
    },
    {
      name: 'ground', marker: 'noise(vP.xz / 64.0)',
      // Under and between the town: dry stone and earth, scrub where it is steep or wide open. No fields.
      fragment: [['vec3 c = mix(vec3(0.036, 0.058, 0.026), vec3(0.078, 0.078, 0.034), smoothstep(0.30, 0.78, field * 0.65 + patch1 * 0.35));',
        `vec3 c = mix(${glslColour('#b9ad96', 0.66)}, ${glslColour('#a8957a', 0.66)}, smoothstep(0.35, 0.7, patch1));
        float scrub = smoothstep(0.46, 0.66, field * 0.55 + patch1 * 0.2 + noise(vP.xz / 6.0) * 0.25 + smoothstep(8.0, 45.0, vP.y) * 0.14);
        c = mix(c, mix(${glslColour('#56633f', 0.7)}, ${glslColour('#7b8058', 0.7)}, noise(vP.xz / 3.0)), scrub * 0.85);${rockPaint(more.rock)}`]],
    },
    {
      name: 'garages', marker: 'Lit from tubes',
      // Seen from the back and the side it is a cream front with windows.
      fragment: [
        ['vec3 c = vec3(0.014, 0.018, 0.023);', `vec3 c = ${glslColour('#d8ccb0', 0.7)};
        vec2 pane = abs(fract(vec2(vAt.x / 3.4, vAt.y / 3.1)) - 0.5);
        c = mix(c, ${glslColour('#3b4652')}, step(0.5, vAt.z) * step(pane.x, 0.22) * step(pane.y, 0.26) * step(0.0, vAt.y) * (1.0 - smoothstep(1.0, 3.0, fs)));`],
        // The pit building: a glass floor on top, under a red roof line.
        ['gl_FragColor = vec4(fogged(c * vec3(3.2, 2.9, 2.5), vDist), 1.0);', `float glaze = step(3.6, vAt.y) * step(vAt.y, 5.5);
        vec3 panes = ${glslColour('#4c6478')} * (0.75 + 0.5 * clamp((vAt.y - 3.6) / 1.9, 0.0, 1.0));
        panes = mix(panes, vec3(0.6), step(abs(fract(vAt.x / 1.7) - 0.5), 0.04) * (1.0 - smoothstep(0.2, 0.8, fs)));
        c = mix(c, panes, glaze);
        c = mix(c, ${glslColour('#e8e4da', 0.8)}, step(3.3, vAt.y) * step(vAt.y, 3.6));
        c = mix(c, ${glslColour('#c0392b')}, smoothstep(5.5 - fh, 5.5 + fh, vAt.y));
        gl_FragColor = vec4(fogged(c, vDist), 1.0);`],
      ],
    },
    // Sharper than at dusk, and not a hole in the road: about as dark as a building's shade.
    { name: 'blob', marker: 'float spill =', fragment: [['smoothstep(0.0, 0.75, d)', 'smoothstep(0.0, 0.5, d)'], ['shade * 0.92', 'shade * 0.74']] },
    // A ghost drawn in light is lost in sunlight: deeper colour, more cover.
    {
      name: 'ghost', marker: 'uSelf > 0.5',
      fragment: [
        ['vec3 s1 = mix(uTone, vec3(1.0), 0.35 * edge) * (0.75 + 1.35 * edge + 0.75 * off);', 'vec3 s1 = uTone * (0.45 + 0.75 * edge + 0.35 * off);'],
        ['clamp(0.15 + 0.85 * edge + 0.75 * off, 0.0, 0.98)', 'clamp(0.42 + 0.58 * edge + 0.55 * off, 0.0, 0.98)'],
      ],
    },
    { name: 'sky', marker: 'float farHill', whole: skyShader(day, more.sky) },
  ]
}

/**
 * Put everything under `root` into daylight. Call once, after it is built and before the shaders are compiled. Returns the
 * names of the shaders it changed, and any text it expected and did not find.
 */
export function toDay(root: THREE.Object3D, day: DayLight, tunnels: Tunnel[] = [], more: DayExtras = {}): { done: string[]; missing: string[] } {
  const glsl = dayGlsl(day, tunnels)
  const all = changes(day, more)
  // With nothing baked, one white texel: everywhere in the sun.
  let white: THREE.DataTexture | null = null
  const shadeUniforms = () => {
    if (!more.shade && !white) {
      white = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat)
      white.needsUpdate = true
    }
    return { uShade: { value: more.shade?.texture ?? white }, uShadeLength: { value: more.shade?.length ?? 1 } }
  }
  const done = new Set<string>()
  const missing: string[] = []
  const seen = new Set<THREE.Material>()
  root.traverse((o) => {
    const material = (o as THREE.Mesh).material
    if (!(material instanceof THREE.ShaderMaterial) || seen.has(material)) return
    seen.add(material)
    const change = all.find((c) => material.fragmentShader.includes(c.marker))
    let text = change?.whole ?? material.fragmentShader
    text = text.replace(DUSK_GLSL, () => glsl).replace(FOG_GLSL, () => glsl)
    const swap = (src: string, swaps: Swap[] = []) => swaps.reduce((t, [from, to]) => {
      if (!t.includes(from)) missing.push(`${change!.name}: ${from}`)
      return t.replace(from, () => to)
    }, src)
    material.fragmentShader = swap(text, change?.fragment)
    material.vertexShader = swap(material.vertexShader, change?.vertex)
    material.needsUpdate = true
    if (change?.name === 'road' || change?.name === 'walls') Object.assign(material.uniforms, shadeUniforms())
    if (change) done.add(change.name)
  })
  return { done: [...done].sort(), missing }
}
