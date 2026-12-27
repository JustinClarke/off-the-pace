// Dust in the air: still in the world, so it is the car that makes it fly. Each speck is drawn as long as the car moves in
// one short exposure. Nothing in the middle of the picture, where the driver is looking. All the movement is in the shader.
import * as THREE from 'three'
import { smoothstep } from '../../replay/onboard/math'
import type { CarSim } from '../core/types'

const N = 260

export class Streaks {
  readonly lines: THREE.LineSegments
  private readonly move = { value: new THREE.Vector3() }
  private readonly amount = { value: 0 }
  /** At most this bright. */
  most = 0.3

  constructor() {
    const seed = new Float32Array(N * 6)
    const end = new Float32Array(N * 2)
    for (let i = 0; i < N; i++)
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
      blending: THREE.AdditiveBlending,
      uniforms: { uMove: this.move, uAmount: this.amount },
      vertexShader: /* glsl */ `
        attribute float aEnd; uniform vec3 uMove; varying float vA;
        void main() {
          vec3 box = vec3(36.0, 9.0, 36.0);
          vec3 p = mod(position * box - cameraPosition, box) - box * 0.5;
          p.y += 0.9;
          vec4 mv = vec4(mat3(viewMatrix) * p, 1.0);
          float wide = length(mv.xy) / max(-mv.z, 0.1);
          vA = (1.0 - aEnd) * smoothstep(0.32, 0.85, wide) * smoothstep(17.0, 9.0, length(p)) * smoothstep(1.2, 3.0, length(p)) * smoothstep(1.2, -0.4, p.y);
          p += aEnd * uMove;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vA; uniform float uAmount;
        void main() { gl_FragColor = vec4(vec3(0.75, 0.72, 0.70) * vA * uAmount, 1.0); }`,
    }))
    this.lines.frustumCulled = false
    this.lines.renderOrder = 5
  }

  update(car: Readonly<CarSim>, calm: boolean) {
    const sn = Math.sin(car.yaw)
    const cs = Math.cos(car.yaw)
    // An exposure of a fortieth of a second.
    this.move.value.set(sn * car.v - cs * car.vLat, 0, cs * car.v + sn * car.vLat).multiplyScalar(1 / 40)
    this.amount.value = calm ? 0 : this.most * smoothstep(38, 86, Math.abs(car.v))
  }
}
