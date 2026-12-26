// The rival in a duel: a hollow, banded copy of the car that cannot be taken for a real one beside you. It glows in one
// colour at any distance, and keeps the rungs that mark the rival on the map and the traces.
import * as THREE from 'three'
import { blockCar, collect } from './cars'
import { FOG_GLSL, type SharedUniforms } from './road'

const SOLID = ['paint', 'dark', 'carbon', 'rain_light', 'tyre', 'rim']

export class Ghost {
  readonly group = new THREE.Group()
  private readonly depth: THREE.Mesh
  private readonly skin: THREE.Mesh

  constructor(color: string, shared: SharedUniforms) {
    const b = blockCar()
    for (const g of [b.dark, b.drs, b.helmet, b.tyre]) g.dispose()
    // Depth first, so only the outside of the car shows and not everything within it.
    this.depth = new THREE.Mesh(b.paint, new THREE.MeshBasicMaterial({ colorWrite: false }))
    this.skin = new THREE.Mesh(b.paint, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      uniforms: { ...shared, uTone: { value: new THREE.Color(color) } },
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vE; varying float vX;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalMatrix * normal; vE = -mv.xyz; vX = position.x;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vN; varying vec3 vE; varying float vX; uniform vec3 uTone;
        ${FOG_GLSL}
        void main() {
          float d = length(vE);
          float rim = pow(1.0 - abs(dot(normalize(vN), vE / d)), 1.6);
          float w = max(fwidth(vX) / 0.3, 0.02);
          float rung = smoothstep(0.32 - w, 0.32 + w, abs(fract(vX / 0.3) - 0.5) * 2.0);
          float body = mix(0.16, 0.42, mix(rung, 0.7, smoothstep(0.3, 1.0, w)));
          // Further off there are fewer pixels to see it by, so they are brighter.
          float far = smoothstep(25.0, 110.0, d);
          vec3 c = mix(uTone, vec3(1.0), 0.6 * rim) * (body + 1.1 * rim + 0.7 * far);
          gl_FragColor = vec4(fogged(c, d * 0.4), clamp(0.5 + 0.5 * rim + far, 0.0, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    this.depth.renderOrder = 2
    this.skin.renderOrder = 3
    for (const m of [this.depth, this.skin]) {
      m.matrixAutoUpdate = false
      m.frustumCulled = false
      this.group.add(m)
    }
  }

  setModel(model: THREE.Object3D) {
    this.skin.geometry.dispose()
    this.skin.geometry = this.depth.geometry = collect(model, SOLID, () => true)
  }

  pose(frame: THREE.Matrix4, on: boolean) {
    this.group.visible = on
    for (const m of [this.depth, this.skin]) {
      m.matrix.copy(frame)
      m.matrixWorldNeedsUpdate = true
    }
  }
}
