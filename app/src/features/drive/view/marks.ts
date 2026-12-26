// The coach's marks beside the road: two posts of light where to brake, filling up as the place comes nearer, and small signs
// where to turn in, touch the inside and run out to. All of it is light, not stone: it stands outside the kerbs and is gone
// before the car could reach it. One mesh, one draw, nothing sent to the chip but a few numbers.
import * as THREE from 'three'
import { mod } from '../../replay/onboard/math'
import { newPathPoint, type TrackModel } from '../../replay/onboard/track'
import type { CoachPlan } from '../core/types'
import { besideRoad, planMarks, type CoachLive, type MarkKind } from './coachLine'
import { DUSK_GLSL, type DuskUniforms } from './dusk'
import { worldAt } from './ground'

const KIND: Record<MarkKind, number> = { turn: 0, apex: 1, exit: 2 }
/** Marks fade away between these distances ahead of the car, metres. Its nose is under 4 m ahead of its middle. */
export const GONE = { from: 15, to: 7 }
export const POST = { w: 0.5, h: 3.8 }

export class CoachMarks {
  readonly mesh: THREE.Mesh
  private readonly u = {
    uCarS: { value: 0 },
    uLen: { value: 1 },
    /** Current corner, the one before, how far the change has gone, strength. */
    uWhich: { value: new THREE.Vector4(-1, -1, 1, 0) },
    uPostL: { value: new THREE.Vector4() },
    uPostR: { value: new THREE.Vector4() },
    /** Countdown 0..1, strength. */
    uCount: { value: new THREE.Vector2() },
  }
  private readonly at = newPathPoint()

  constructor(private readonly track: TrackModel, u: DuskUniforms) {
    this.u.uLen.value = track.length
    this.mesh = new THREE.Mesh(this.build(null), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { ...u, ...this.u },
      vertexShader: /* glsl */ `
        attribute vec2 aAt; attribute vec4 aMark; // across, up; s, corner, kind, way
        uniform float uCarS; uniform float uLen; uniform vec4 uWhich; uniform vec4 uPostL; uniform vec4 uPostR; uniform vec2 uCount;
        varying vec2 vAt; varying float vKind; varying float vA; varying float vDist; varying float vWay;
        void main() {
          vKind = aMark.z; vWay = aMark.w; vAt = aAt;
          vec3 foot = position;
          float to, size = 1.0;
          if (aMark.z > 2.5) {
            vec4 post = aMark.w < 0.0 ? uPostL : uPostR;
            foot = post.xyz; to = post.w;
            vA = uCount.y * smoothstep(${GONE.to.toFixed(1)}, ${GONE.from.toFixed(1)}, to);
          } else {
            to = mod(aMark.x - uCarS, uLen);
            vA = (abs(aMark.y - uWhich.x) < 0.5 ? uWhich.z : abs(aMark.y - uWhich.y) < 0.5 ? 1.0 : 0.0) * uWhich.w;
            vA *= smoothstep(${GONE.to.toFixed(1)}, ${GONE.from.toFixed(1)}, to) * smoothstep(150.0, 105.0, to);
          }
          vec2 right = normalize(vec2(viewMatrix[0][0], viewMatrix[2][0]));
          vec2 wh = aMark.z > 2.5 ? vec2(${(POST.w / 2).toFixed(3)}, ${POST.h.toFixed(1)}) : vec2(0.80, 2.0);
          vec3 p = foot + vec3(right.x, 0.0, right.y) * aAt.x * wh.x + vec3(0.0, aAt.y * wh.y, 0.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vDist = length(mv.xyz);
          gl_Position = vA > 0.003 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vAt; varying float vKind; varying float vA; varying float vDist; varying float vWay; uniform vec2 uCount;
        ${DUSK_GLSL}
        void main() {
          float ink, rim; vec3 c;
          if (vKind > 2.5) {
            // Fills from the ground up: amber while there is time, red and full when there is none.
            float fh = max(fwidth(vAt.y), 1e-4), x = abs(vAt.x), fx = max(fwidth(vAt.x), 1e-4);
            float full = 1.0 - smoothstep(uCount.x - fh * 0.5, uCount.x + fh * 0.5, vAt.y);
            float seg = 1.0 - smoothstep(0.42 - fh * 3.0, 0.42 + fh * 3.0, abs(fract(vAt.y * 3.0) - 0.5));
            float now = smoothstep(0.93, 1.0, uCount.x);
            c = mix(vec3(1.15, 0.52, 0.03), vec3(1.25, 0.05, 0.02), now);
            float body = 1.0 - smoothstep(0.80 - fx, 0.80 + fx, x);
            ink = body * mix(seg, 1.0, now) * mix(0.26, 1.0, full);
            rim = 0.42;
          } else {
            vec2 p = vec2(vAt.x, vAt.y * 2.5 - 1.5); // the sign is the top 1.6 m of 2 m; the rest is its stem
            float e = max(fwidth(p.x), 1e-4) * 1.2, k;
            if (vKind < 0.5) {
              // Turn in: one arrow head, pointing the way round.
              float x = p.x * vWay; k = max(abs(p.y) * 0.85 + x * 0.75 - 0.52, -x - 0.62 + 0.0);
              k = max(k, -(abs(p.y) * 0.85 + x * 0.75 + 0.18));
              c = vec3(0.90, 0.94, 0.98);
            } else if (vKind < 1.5) {
              // The inside: a diamond.
              k = abs(p.x) * 1.15 + abs(p.y) * 0.85 - 0.62; k = max(k, -(k + 0.34));
              c = vec3(0.90, 0.94, 0.98);
            } else {
              // Run out to here: two chevrons, up the road.
              float q = p.y + abs(p.x) * 0.75; k = abs(abs(q - 0.12) - 0.36) - 0.17; k = max(k, abs(p.x) - 0.72);
              c = vec3(0.12, 0.90, 0.30);
            }
            ink = 1.0 - smoothstep(-e, e, k);
            rim = 0.62 * (1.0 - smoothstep(0.10, 0.10 + 2.0 * e, k));
            float stem = (1.0 - smoothstep(0.03, 0.03 + e, abs(p.x))) * step(p.y, -0.75);
            ink = max(ink, stem * 0.45);
          }
          float a = max(ink, rim) * vA;
          if (a < 0.004) discard;
          c = mix(vec3(0.010, 0.014, 0.020), c, ink / max(ink, max(rim, 1e-3)));
          gl_FragColor = vec4(fogged(c, vDist * 0.3), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
    this.mesh.matrixAutoUpdate = false
  }

  private build(plan: CoachPlan | null) {
    const pos: number[] = []
    const at: number[] = []
    const mark: number[] = []
    const index: number[] = []
    const quad = (x: number, y: number, z: number, s: number, corner: number, kind: number, way: number) => {
      const n = pos.length / 3
      for (const [a, b] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
        pos.push(x, y, z)
        at.push(a, b)
        mark.push(s, corner, kind, way)
      }
      index.push(n, n + 1, n + 2, n, n + 2, n + 3)
    }
    quad(0, 0, 0, 0, -9, 3, -1)
    quad(0, 0, 0, 0, -9, 3, 1)
    if (plan) for (const k of planMarks(this.track, plan)) {
      worldAt(this.track, k.s, k.lat, this.at)
      quad(this.at.x, this.at.y - 0.05, this.at.z, k.s, k.corner, KIND[k.kind], k.way)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 2))
    g.setAttribute('aMark', new THREE.Float32BufferAttribute(mark, 4))
    g.setIndex(index)
    return g
  }

  setPlan(plan: CoachPlan | null) {
    this.mesh.geometry.dispose()
    this.mesh.geometry = this.build(plan)
  }

  /** `strength` 0..1: how much of this to show at all. */
  update(live: CoachLive | null, carS: number, strength: number) {
    const { u, track } = this
    this.mesh.visible = live !== null && strength > 0.01
    if (!live || !this.mesh.visible) return
    u.uCarS.value = mod(carS, track.length)
    u.uWhich.value.set(live.current, live.before, live.swap, strength)
    // Shown while it is still ahead and still needed.
    u.uCount.value.set(live.count, strength * Math.min(1, live.gain) * live.swap * (live.from < live.lead ? Math.min(1, (live.lead - live.from) / 40) : 0))
    const s = carS + live.from
    this.post(s, -1, live.from, u.uPostL.value)
    this.post(s, 1, live.from, u.uPostR.value)
  }

  private post(s: number, q: 1 | -1, from: number, out: THREE.Vector4) {
    const { at } = this
    worldAt(this.track, s, besideRoad(this.track, s, q), at)
    out.set(at.x, at.y - 0.05, at.z, from)
  }
}
