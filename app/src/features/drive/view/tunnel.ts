// A roofed stretch: one mesh along the road for the roof, both walls, the walkway, the deck on top and the two mouths, and
// one for the lamps. The light inside is constant. Nothing in it pulses: at speed the lamps pass far too often for that.
import * as THREE from 'three'
import { smoothstep } from '../../replay/onboard/math'
import { newPathPoint, sampleArray, samplePath, type TrackModel } from '../../replay/onboard/track'
import { NOISE_GLSL, type DuskUniforms } from './dusk'
import type { Identity } from './identity'

export type Tunnel = NonNullable<Identity['tunnels']>[number]

/** Metres of daylight that reach in from a mouth. */
export const REACH_IN = 25
/** The light inside, linear. */
export const INSIDE: [number, number, number] = [0.74, 0.5, 0.28]
/** Lamps: metres right of the middle, and above the road. */
export const LAMP = { lat: 5.8, up: 5.42 }

/** 0..1: how far into a tunnel the car is, eased over `ramp` metres from each mouth. */
export function insideAt(tunnels: Tunnel[], s: number, ramp = REACH_IN): number {
  let k = 0
  for (const t of tunnels) k = Math.max(k, smoothstep(t.from, t.from + ramp, s) * smoothstep(t.to, t.to - ramp, s))
  return k
}

/**
 * Exposure by place, so it cannot pump: up as the road goes in, back down once it is out, so the day is too bright for a
 * moment. Calm: hardly at all, and over longer.
 */
export function exposureAt(tunnels: Tunnel[], s: number, outside: number, calm: boolean): number {
  let e = outside
  for (const t of tunnels) {
    const up = calm ? smoothstep(t.from + 5, t.from + 155, s) : smoothstep(t.from + 5, t.from + 70, s)
    const down = calm ? smoothstep(t.to - 10, t.to + 140, s) : smoothstep(t.to - 10, t.to + 60, s)
    e = Math.max(e, outside + ((calm ? 1.12 : t.exposure) - outside) * up * (1 - down))
  }
  return e
}

const enum Face { Roof, Right, Left, Floor, Deck, Outer, Frame }

export function buildTunnel(u: DuskUniforms, m: TrackModel, tunnels: Tunnel[], light: string, calm: { value: number }): THREE.Mesh[] {
  const pos: number[] = []
  const at: number[] = []
  const index: number[] = []
  const lampPos: number[] = []
  const lampAt: number[] = []
  const lampIndex: number[] = []
  const p = newPathPoint()
  const point = (s: number, lat: number, up: number): number[] => {
    samplePath(m, s, p)
    return [p.x - Math.cos(p.yaw) * lat, p.y + up, p.z + Math.sin(p.yaw) * lat]
  }
  /** Quad from s0 to s1 between two points of the section, [lat, height]. */
  const strip = (s0: number, s1: number, a: number[], b: number[], a1: number[], b1: number[], face: Face, out: [number[], number[], number[]] = [pos, at, index]) => {
    const [P, A, I] = out
    const k = P.length / 3
    for (const [s, q] of [[s0, a], [s0, b], [s1, b1], [s1, a1]] as const) {
      P.push(...point(s, q[0], q[1]))
      A.push(s, q[0], q[1], face)
    }
    I.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  for (const t of tunnels) {
    const steps = Math.ceil((t.to - t.from) / 3)
    const step = (t.to - t.from) / steps
    const sides = (s: number) => ({ l: -(sampleArray(m, m.vergeL, s) + t.left), r: sampleArray(m, m.vergeR, s) + t.right, wl: -sampleArray(m, m.vergeL, s), wr: sampleArray(m, m.vergeR, s) })
    for (let i = 0; i < steps; i++) {
      const s0 = t.from + i * step
      const s1 = s0 + step
      const a = sides(s0)
      const b = sides(s1)
      const H = t.high
      strip(s0, s1, [a.l, H], [a.r, H], [b.l, H], [b.r, H], Face.Roof)
      strip(s0, s1, [a.r, -0.6], [a.r, H], [b.r, -0.6], [b.r, H], Face.Right)
      strip(s0, s1, [a.l, -0.6], [a.l, H], [b.l, -0.6], [b.l, H], Face.Left)
      // Walkway behind the left rail, and the narrow strip behind the right one.
      strip(s0, s1, [a.l, -0.08], [a.wl, -0.1], [b.l, -0.08], [b.wl, -0.1], Face.Floor)
      strip(s0, s1, [a.wr, -0.1], [a.r, -0.08], [b.wr, -0.1], [b.r, -0.08], Face.Floor)
      // The deck on top, and the faces the harbour sees.
      strip(s0, s1, [a.l - 0.6, 8], [a.r + 2, 8], [b.l - 0.6, 8], [b.r + 2, 8], Face.Deck)
      strip(s0, s1, [a.l - 0.6, H], [a.l - 0.6, 8], [b.l - 0.6, H], [b.l - 0.6, 8], Face.Outer)
      strip(s0, s1, [a.l, H], [a.l - 0.6, H], [b.l, H], [b.l - 0.6, H], Face.Outer)
      strip(s0, s1, [a.l - 0.05, -12], [a.l - 0.05, -0.08], [b.l - 0.05, -12], [b.l - 0.05, -0.08], Face.Outer)
      strip(s0, s1, [a.r + 2, -1], [a.r + 2, 8], [b.r + 2, -1], [b.r + 2, 8], Face.Outer)
      const lamp = t.lampSide === 'R' ? LAMP.lat : -LAMP.lat
      strip(s0, s1, [lamp - 0.18, LAMP.up], [lamp + 0.18, LAMP.up], [lamp - 0.18, LAMP.up], [lamp + 0.18, LAMP.up], Face.Roof, [lampPos, lampAt, lampIndex])
      strip(s0, s1, [lamp - 0.18, LAMP.up], [lamp - 0.18, LAMP.up + 0.17], [lamp - 0.18, LAMP.up], [lamp - 0.18, LAMP.up + 0.17], Face.Roof, [lampPos, lampAt, lampIndex])
    }
    // The mouths: a plain square frame, 1.2 m deep.
    for (const [s0, s1] of [[t.from - 0.6, t.from + 0.6], [t.to - 0.6, t.to + 0.6]]) {
      const a = sides(s0)
      const box = (l: number, r: number, y0: number, y1: number) => {
        for (const s of [s0, s1]) strip(s, s, [l, y0], [r, y0], [l, y1], [r, y1], Face.Frame)
        strip(s0, s1, [l, y0], [r, y0], [l, y0], [r, y0], Face.Frame)
        strip(s0, s1, [l, y1], [r, y1], [l, y1], [r, y1], Face.Frame)
        strip(s0, s1, [l, y0], [l, y1], [l, y0], [l, y1], Face.Frame)
        strip(s0, s1, [r, y0], [r, y1], [r, y0], [r, y1], Face.Frame)
      }
      box(a.l - 1.4, a.r + 2.2, t.high - 0.04, 8.3)
      box(a.r - 0.04, a.r + 1.2, -1, t.high)
      box(a.l - 1.2, a.l + 0.04, -1, t.high)
    }
  }
  const geometry = (P: number[], A: number[], I: number[]) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
    g.setAttribute('aAt', new THREE.Float32BufferAttribute(A, 4))
    g.setIndex(I)
    g.computeBoundingSphere()
    return g
  }
  const hex = (h: string) => `vec3(${new THREE.Color(h).toArray().map((v) => v.toFixed(4)).join(', ')})`
  const spans = tunnels.map((t) => `vec2(${t.from.toFixed(1)}, ${t.to.toFixed(1)})`)
  const vertex = /* glsl */ `
    attribute vec4 aAt; varying vec4 vAt; varying float vDist;
    void main() { vAt = aAt; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`
  const shell = new THREE.Mesh(geometry(pos, at, index), new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u },
    vertexShader: vertex,
    fragmentShader: /* glsl */ `
      varying vec4 vAt; varying float vDist;
      ${light}
      ${NOISE_GLSL}
      float line1(float x, float every, float wide, float w) { return clamp((wide * 0.5 - abs(fract(x / every + 0.5) - 0.5) * every) / w + 0.5, 0.0, 1.0); }
      void main() {
        float s = vAt.x, lat = vAt.y, h = vAt.z;
        int face = int(vAt.w + 0.5);
        vec2 span = ${spans[0]};
        ${spans.slice(1).map((v) => `if (s > ${v}.x - 2.0) span = ${v};`).join('')}
        float fs = max(fwidth(s), 1e-3), fh = max(fwidth(h), 1e-3), fl = max(fwidth(lat), 1e-3);
        float far = smoothstep(0.1, 0.5, fs);
        vec3 c; vec3 inside = vec3(${INSIDE.map((v) => v.toFixed(2)).join(', ')});
        if (face == ${Face.Left}) {
          // Open to the sea between the posts: real holes.
          if (h > 1.1 && h < 3.8 && abs(fract(s / 6.0) - 0.5) * 6.0 < 2.6 && s > span.x + 8.0 && s < span.y - 8.0) discard;
          c = ${hex('#7c8592')} * (0.9 + 0.2 * noise(vec2(s * 0.3, h * 1.4)));
          c *= 1.0 - 0.35 * line1(h - 1.1, 2.7, 0.14, fh);
        } else if (face == ${Face.Right}) {
          float panel = step(fract(s / 16.0), 0.5);
          vec2 q = vec2(s / 0.6 + 0.5 * mod(floor(h / 0.3), 2.0), h / 0.3);
          vec2 e = abs(fract(q) - 0.5), w = max(fwidth(q), 1e-4);
          // Fine joints, seen only close to.
          float joint = max(smoothstep(0.49 - w.x, 0.49, e.x), smoothstep(0.48 - w.y, 0.48, e.y)) * (1.0 - smoothstep(9.0, 15.0, vDist));
          vec3 tile = ${hex('#efe3d4')} * (0.985 + 0.03 * hash(floor(q))) * (1.0 - 0.13 * joint);
          vec3 concrete = ${hex('#77716a')} * (0.9 + 0.2 * noise(vec2(s * 0.5, h * 2.0)));
          c = mix(concrete, tile * 0.98, panel * step(0.35, h));
          // A thin metal frame round each panel, and uprights across it.
          float frame = max(line1(s, 8.0, 0.3, fs), line1(s + 4.0, 16.0, 8.0, fs) * max(line1(s, 2.0, 0.1, fs) * (1.0 - far), max(line1(h - 2.7, 9.0, 0.1, fh), line1(h - 0.4, 9.0, 0.16, fh))));
          c = mix(c, ${hex('#8c8a86')}, frame * step(0.35, h) * 0.75);
          // A dark doorway now and then.
          float door = line1(s - 27.0, 60.0, 5.0, fs) * (1.0 - smoothstep(3.0 - fh, 3.0, h));
          c = mix(c, vec3(0.025, 0.02, 0.018), door);
          c *= 0.82 + 0.3 * smoothstep(1.0, 5.0, h);
        } else if (face == ${Face.Roof}) {
          c = ${hex('#747d8c')} * (0.78 + 0.22 * noise(vec2(s * 0.4, lat * 0.8)));
          c *= 1.0 - 0.45 * line1(s, 12.0, 0.18, fs) * (1.0 - far);
          // Ducts along the left third.
          float duct = max(line1(lat + 5.6, 40.0, 0.9, fl), line1(lat + 3.9, 40.0, 0.5, fl));
          c = mix(c, c * 0.3, duct);
          c *= 1.0 + 0.9 * exp(-abs(lat - ${LAMP.lat.toFixed(1)}) / 0.7);
        } else if (face == ${Face.Floor}) c = ${hex('#8c857b')} * (0.9 + 0.2 * noise(vec2(s * 0.6, lat * 2.0)));
        else if (face == ${Face.Deck}) c = ${hex('#a8705a')} * (0.9 + 0.2 * noise(vec2(s * 0.3, lat * 0.3)));
        else if (face == ${Face.Outer}) {
          c = ${hex('#cdbb9c')} * (0.9 + 0.2 * noise(vec2(s * 0.2, h * 0.7)));
          c *= 1.0 - 0.3 * line1(h, 2.0, 0.12, fh) - 0.25 * line1(s, 6.0, 0.14, fs) * (1.0 - far);
        } else c = ${hex('#b9b2a6')} * (0.92 + 0.16 * noise(vec2(s * 0.7 + lat, h * 1.3)));

        bool under = face == ${Face.Roof} || face == ${Face.Right} || face == ${Face.Left} || face == ${Face.Floor};
        vec3 lit;
        if (under) {
          float mouth = max(1.0 - smoothstep(span.x, span.x + ${REACH_IN.toFixed(1)}, s), smoothstep(span.y - ${REACH_IN.toFixed(1)}, span.y, s));
          lit = mix(inside, vec3(1.04, 1.02, 1.0), mouth);
          // Day spills a little way in from the openings, the same all along.
          float opening = face == ${Face.Floor} || face == ${Face.Roof} ? smoothstep(-5.0, -10.5, lat) : 0.0;
          lit = mix(lit, vec3(1.15, 1.0, 0.8), opening * opening * 0.55);
        } else lit = daylight(face == ${Face.Deck} ? vec3(0.0, 1.0, 0.0) : vec3(-0.3, 0.3, 0.9)) + 0.3;
        gl_FragColor = vec4(fogged(c * lit, vDist * (under ? 0.4 : 1.0)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  const lamps = new THREE.Mesh(geometry(lampPos, lampAt, lampIndex), new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u, uCalm: calm },
    vertexShader: vertex,
    fragmentShader: /* glsl */ `
      varying vec4 vAt; varying float vDist; uniform float uCalm;
      ${light}
      void main() {
        float s = vAt.x, fs = max(fwidth(s), 1e-3);
        vec3 white = ${hex('#fff1dc')} * 2.2, amber = ${hex('#ffb052')} * 2.2;
        float one = mod(floor(s / 3.0), 2.0);
        float on = clamp((0.6 - abs(fract(s / 3.0) - 0.5) * 3.0) / fs + 0.5, 0.0, 1.0);
        vec3 apart = mix(vec3(0.05, 0.035, 0.025), one > 0.5 ? white : amber, on);
        // Far off, and always when calm, one even strip.
        vec3 whole = (white + amber) * 0.22;
        float join = max(uCalm, smoothstep(18.0, 30.0, vDist));
        gl_FragColor = vec4(fogged(mix(apart, whole, join), vDist * 0.3), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  shell.matrixAutoUpdate = lamps.matrixAutoUpdate = false
  return [shell, lamps]
}

