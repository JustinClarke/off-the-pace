// What the replay leaves open because nobody drives into it: walls where the verge is narrow (the pit lane, the bridge), the
// underside of the bridge, and fences to pass.
import * as THREE from 'three'
import { buildBarriers } from '../../replay/onboard/scenery'
import type { TrackModel } from '../../replay/onboard/track'
import { glslColour } from './day'
import { DUSK_GLSL, NOISE_GLSL, type DuskUniforms } from './dusk'
import type { Identity } from './identity'

/** scenery.ts builds no wall where the verge is narrower than this. */
const REPLAY_GAP = 1.3

/** scenery.ts stands its walls this far inside the end of the verge. The car is stopped at the end of it. */
const INSET = 0.25

/** Every wall exactly where the physics has it, with none missing: an unseen wall is a lie. */
export function buildWalls(track: TrackModel, u: DuskUniforms, side: THREE.Texture, walls?: Identity['walls']): THREE.Mesh[] {
  const out = (v: Float32Array) => v.map((q) => q + INSET)
  const m: TrackModel = { ...track, vergeL: out(track.vergeL), vergeR: out(track.vergeR) }
  const barrier = buildBarriers(m, u)
  const old = barrier.material as THREE.ShaderMaterial
  const material = wallMaterial(old.vertexShader, u, side, track.length)
  if (walls) material.fragmentShader = wallShader(material.fragmentShader, walls).text
  barrier.material = material
  old.dispose()
  const gaps = gapWalls(m, barrier)
  return gaps ? [barrier, gaps] : [barrier]
}

/**
 * Steel rails, concrete and plain coloured boards in turn, so the wall beside the car is something that goes past. On the
 * outside of a bend, big arrows that always point the way round. A strip of light runs along the top of all of it.
 */
function wallMaterial(vertexShader: string, u: DuskUniforms, side: THREE.Texture, length: number) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u, uSide: { value: side }, uLength: { value: length } },
    vertexShader,
    fragmentShader: /* glsl */ `
      varying vec3 vAt; varying float vDist; uniform vec3 uStatus; uniform sampler2D uSide; uniform float uLength;
      uniform vec4 uFlash; uniform vec2 uWave;
      ${DUSK_GLSL}
      ${NOISE_GLSL}
      void main() {
        float s = vAt.x, h = vAt.y, fs = max(fwidth(s), 1e-4), fh = max(fwidth(h), 1e-4);
        float lamp = texture2D(uSide, vec2(s / uLength, 0.5)).b;
        float run = floor(s / 48.0), pick = hash(vec2(run, 3.7)), joint = abs(fract(s / 4.0) - 0.5) * 4.0;
        vec3 c;
        if (pick < 0.42) {
          // Three steel rails on posts.
          float rail = abs(fract(clamp(h, 0.0, 0.89) * 3.35) - 0.5) * 2.0;
          c = vec3(0.19, 0.20, 0.215) * (0.35 + 0.75 * (1.0 - rail * rail));
          c *= 1.0 - 0.55 * smoothstep(0.80, 0.95, rail) * (1.0 - smoothstep(0.1, 0.4, fh));
          c *= 1.0 - 0.4 * (1.0 - smoothstep(0.06, 0.06 + fs, joint));
        } else if (pick < 0.72) {
          c = vec3(0.21, 0.212, 0.215) * (0.86 + 0.28 * noise(vec2(s * 0.7, h * 3.0)) * exp(-vDist / 60.0) + 0.05);
          c *= 1.0 - 0.7 * (1.0 - smoothstep(0.03, 0.03 + fs, joint));
        } else {
          // Boards in quiet colours. No words: there is nothing here to sell.
          float b = hash(vec2(floor(s / 12.0), 9.1));
          vec3 one = b < 0.3 ? vec3(0.030, 0.105, 0.150) : b < 0.55 ? vec3(0.185, 0.060, 0.035) : b < 0.8 ? vec3(0.200, 0.205, 0.210) : vec3(0.030, 0.090, 0.070);
          float slash = step(0.72, fract((s + h * 0.8) / 12.0));
          c = mix(one, one * 2.1 + 0.03, slash * (1.0 - smoothstep(1.0, 4.0, fs)));
          c *= 1.0 - 0.8 * (1.0 - smoothstep(0.05, 0.05 + fs, abs(fract(s / 12.0) - 0.5) * 12.0));
        }
        c *= (0.55 + 0.45 * smoothstep(-0.1, 0.5, h)) * (0.62 + 0.95 * lamp);
        float amt = smoothstep(0.35, 0.8, abs(vAt.z));
        float p = fract(s / 3.0 + abs(h - 0.5) * 0.55);
        float chev = smoothstep(0.0, 0.06 + fs / 3.0, p) - smoothstep(0.42, 0.48 + fs / 3.0, p);
        chev = mix(chev, 0.42, smoothstep(0.3, 1.0, fs / 3.0));
        c = mix(c, mix(vec3(0.016), vec3(0.52, 0.54, 0.56), chev), amt * step(0.08, h) * step(h, 0.86));
        // Small reflectors every 8 m.
        float spot = band1(abs(fract(s / 8.0) - 0.5) * 8.0, 0.12, fs) * smoothstep(0.70 - fh, 0.70, h) * (1.0 - smoothstep(0.80, 0.80 + fh, h));
        c += vec3(1.2, 0.62, 0.12) * spot * (1.0 - amt) * exp(-vDist / 160.0);
        float top = smoothstep(0.9 - fh, 0.9, h);
        // The flourish runs away down the strip ahead of the car.
        float behind = uWave.x - (s > uLength - 60.0 ? s - uLength : s);
        float wave = uFlash.a * smoothstep(0.0, 14.0, behind) * exp(-max(behind, 0.0) / uWave.y);
        c = mix(c, mix(uStatus, uFlash.rgb * 1.9, min(wave * 1.3, 1.0)), top);
        c += uFlash.rgb * wave * 0.10;
        gl_FragColor = vec4(fogged(c, vDist * 0.8), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`.replace('void main()', () => 'float band1(float x, float a, float w) { return 1.0 - smoothstep(a, a + w, x); }\n      void main()'),
  })
}

/**
 * A street circuit's walls: steel rail nearly all the way, a few plain panels, an end post now and then. No concrete. Returns
 * the new text, and whether a part it replaces was not found.
 */
export function wallShader(src: string, w: NonNullable<Identity['walls']>): { text: string; missing: string[] } {
  const start = src.indexOf('float run = floor(s / 48.0)')
  const end = src.indexOf('c *= (0.55 + 0.45 * smoothstep(-0.1, 0.5, h))')
  if (start < 0 || end < 0) return { text: src, missing: ['the wall kinds'] }
  const n = w.panelColours.length
  const colours = w.panelColours.map((hex, i) => `${i < n - 1 ? `b < ${((i + 1) / n).toFixed(3)} ? ` : ''}${glslColour(hex, 0.85)}`).join(' : ')
  const post = !w.endPosts ? '' : /* glsl */ `
        c = mix(c, ${glslColour(w.endPosts, 0.85)}, band1(abs(fract(s / 96.0) - 0.5) * 96.0, 0.15, fs));`
  const body = /* glsl */ `float pick = hash(vec2(floor(s / 24.0), 3.7)), joint = abs(fract(s / 4.0) - 0.5) * 4.0;
        vec3 c;
        if (pick < ${w.rail.toFixed(3)}) {
          // Three rails of galvanised steel on posts, dark between them.
          float rail = abs(fract(clamp(h, 0.0, 0.89) * 3.35) - 0.5) * 2.0;
          float far = smoothstep(0.08, 0.3, fh);
          c = ${glslColour(w.railColour, 0.9)} * mix(0.62 + 0.55 * (1.0 - rail * rail), 0.95, far);
          c *= 1.0 - 0.8 * smoothstep(0.74, 0.86, rail) * (1.0 - far);
          c *= 1.0 - 0.5 * (1.0 - smoothstep(0.06, 0.06 + fs, joint));
        } else {
          float b = hash(vec2(floor(s / 24.0), 9.1));
          c = ${colours};
          c *= 1.0 - 0.6 * (1.0 - smoothstep(0.03, 0.03 + fs, abs(fract(s / 4.0) - 0.5) * 4.0));
        }${post}
        `
  return { text: src.slice(0, start) + body + src.slice(end), missing: [] }
}

/** Above the wall, metres. */
export const FENCE = { foot: 0.95, top: 3.6, lean: 0.35 }

/** Debris fence: posts, two cables and a mesh that is only a faint veil, so the next corner still shows through it. */
export function buildFence(m: TrackModel, u: DuskUniforms, on: { fenceL: Uint8Array; fenceR: Uint8Array }): THREE.Mesh | null {
  const pos: number[] = []
  const at: number[] = []
  const index: number[] = []
  for (const side of [-1, 1]) {
    const verge = side < 0 ? m.vergeL : m.vergeR
    const has = side < 0 ? on.fenceL : on.fenceR
    let prev = -1
    for (let q = 0; q <= m.n; q++) {
      const i = q % m.n
      if (!has[i]) {
        prev = -1
        continue
      }
      const v = pos.length / 3
      for (const [h, out] of [[FENCE.foot, 0.1], [FENCE.top - 0.7, 0.1], [FENCE.top, 0.1 + FENCE.lean]]) {
        const lat = side * (verge[i] + out)
        pos.push(m.x[i] - Math.cos(m.yaw[i]) * lat, m.y[i] + h, m.z[i] + Math.sin(m.yaw[i]) * lat)
        at.push(q * m.step, h)
      }
      if (prev >= 0) for (const c of [0, 1]) index.push(prev + c, prev + c + 1, v + c, prev + c + 1, v + c + 1, v + c)
      prev = v
    }
  }
  if (!index.length) return null
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 2))
  g.setIndex(index)
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      attribute vec2 aAt; varying vec2 vAt; varying float vDist;
      void main() { vAt = aAt; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt; varying float vDist;
      ${DUSK_GLSL}
      float wire(float x, float t, float w) { return clamp((t + w * 0.5 - abs(fract(x) - 0.5)) / max(w, t * 2.0), 0.0, 1.0) * min(1.0, t * 2.0 / w + step(w, t * 2.0)); }
      void main() {
        float fs = max(fwidth(vAt.x), 1e-4), fh = max(fwidth(vAt.y), 1e-4);
        float post = wire(vAt.x / 4.0, 0.0125, fs / 4.0);
        float cable = max(1.0 - smoothstep(0.02, 0.03 + fh, abs(vAt.y - 2.9)), 1.0 - smoothstep(0.02, 0.03 + fh, abs(vAt.y - 1.9)));
        float net = max(wire(vAt.x / 0.16, 0.05, fs / 0.16), wire(vAt.y / 0.16, 0.05, fh / 0.16));
        float a = max(max(post * 0.9, cable * 0.5), min(net, 0.5) * 0.34);
        gl_FragColor = vec4(fogged(vec3(0.13, 0.14, 0.155), vDist), a * exp(-vDist / 420.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.matrixAutoUpdate = false
  mesh.renderOrder = 1
  return mesh
}

function gapWalls(m: TrackModel, barrier: THREE.Mesh): THREE.Mesh | null {
  const pos: number[] = []
  const at: number[] = []
  const index: number[] = []
  for (const side of [-1, 1]) {
    const verge = side < 0 ? m.vergeL : m.vergeR
    const half = side < 0 ? m.halfL : m.halfR
    const open = (i: number) => verge[i] - half[i] < REPLAY_GAP
    let prev = -1
    for (let q = 0; q <= m.n; q++) {
      const i = q % m.n
      // One sample past each end, to meet the wall that is there.
      if (!open(i) && !open((i + 1) % m.n) && !open((i + m.n - 1) % m.n)) {
        prev = -1
        continue
      }
      const lat = side * (verge[i] - INSET)
      const x = m.x[i] - Math.cos(m.yaw[i]) * lat
      const z = m.z[i] + Math.sin(m.yaw[i]) * lat
      const tall = 1
      const v = pos.length / 3
      pos.push(x, m.y[i] - 0.6, z, x, m.y[i] + tall, z)
      at.push(q * m.step, -0.6 / tall, 0, q * m.step, 1, 0)
      if (prev >= 0) index.push(prev, prev + 1, v, prev + 1, v + 1, v)
      prev = v
    }
  }
  if (!index.length) return null
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 3))
  g.setIndex(index)
  const mesh = new THREE.Mesh(g, barrier.material)
  mesh.matrixAutoUpdate = false
  return mesh
}

/** Close the bridge from below and give its sides an edge, so it reads as a bridge to a driver about to go under it. */
export function buildBridgeUnderside(m: TrackModel, u: DuskUniforms): THREE.Mesh | null {
  const pos: number[] = []
  const at: number[] = []
  const index: number[] = []
  let prev = -1
  for (let q = 0; q <= m.n; q++) {
    const i = q % m.n
    if (!(m.bridge[i] > 0)) {
      prev = -1
      continue
    }
    const v = pos.length / 3
    const l = -(m.vergeL[i] + 0.12)
    const r = m.vergeR[i] + 0.12
    const cs = Math.cos(m.yaw[i])
    const sn = Math.sin(m.yaw[i])
    const push = (lat: number, y: number, edge: number) => {
      pos.push(m.x[i] - cs * lat, m.y[i] + y, m.z[i] + sn * lat)
      at.push(q * m.step, edge)
    }
    push(l, 0.12, 1); push(l, -1.15, 0); push(r, -1.15, 0); push(r, 0.12, 1)
    if (prev >= 0) for (const c of [0, 1, 2]) index.push(prev + c, prev + c + 1, v + c, prev + c + 1, v + c + 1, v + c)
    prev = v
  }
  if (!index.length) return null
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 2))
  g.setIndex(index)
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      attribute vec2 aAt; varying vec2 vAt; varying float vDist;
      void main() { vAt = aAt; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt; varying float vDist;
      ${DUSK_GLSL}
      void main() {
        float fs = max(fwidth(vAt.x), 1e-4);
        vec3 c = vec3(0.020, 0.024, 0.030);
        c *= 1.0 + 0.5 * (1.0 - smoothstep(0.0, 0.3 + fs, abs(fract(vAt.x / 4.0) - 0.5) * 4.0));
        c = mix(c, vec3(0.20, 0.22, 0.25), smoothstep(0.55, 0.62, vAt.y) * (1.0 - smoothstep(0.80, 0.86, vAt.y)));
        gl_FragColor = vec4(fogged(c, vDist), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.matrixAutoUpdate = false
  return mesh
}
