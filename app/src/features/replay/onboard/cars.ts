// The cars. Distant ones are instanced, a few draw calls for the whole field; the driven car and its neighbours are full rigs.
//
// Car model and parts of the rig recipe: "undercut", MIT License, Copyright (c) 2026 Devansh121.
// Full notice: public/replay/THIRD_PARTY.txt
import * as THREE from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { CarState } from './motion'

const ASSETS = `${import.meta.env.BASE_URL}replay/`
const TYRE_R = 0.36
const CORNERS = ['FL', 'FR', 'RL', 'RR'] as const
/** Pivots in the model's frame: +X forward, +Y up, +Z to the car's right. */
const HUB: Record<(typeof CORNERS)[number], [number, number]> = { FL: [1.8, -0.81], FR: [1.8, 0.81], RL: [-1.8, -0.775], RR: [-1.8, 0.775] }
const KINGPIN = 0.138
const FLAP: [number, number] = [-2.511, 0.9414]
const FLAP_OPEN = THREE.MathUtils.degToRad(22)
export const REAR_LIGHT: [number, number] = [-2.56, 0.33]
const NEAR_RIGS = 2

export interface CarLook {
  code: string
  number: number
  colour: THREE.Color
  /** Tells team-mates apart. */
  helmet: THREE.Color
}

export async function loadModel(name: 'far' | 'mobile' | 'high'): Promise<THREE.Object3D> {
  const draco = new DRACOLoader().setDecoderPath({ js: `${ASSETS}draco/draco_wasm_wrapper.js`, wasm: `${ASSETS}draco/draco_decoder.wasm` })
  try {
    const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync(`${ASSETS}car/car_${name}.glb`)
    const root = gltf.scene.getObjectByName('car')
    if (!root) throw new Error('car model has no root node')
    return root
  } finally {
    draco.dispose()
  }
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose()
    if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
      o.geometry.dispose()
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) disposeMaterial(m)
    }
  })
}

function disposeMaterial(m: THREE.Material) {
  for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose()
  m.dispose()
}

/** Join every mesh under `nodes` whose material is in `mats` into one plain geometry in the car's frame. */
export function collect(root: THREE.Object3D, mats: string[], keep: (o: THREE.Object3D) => boolean): THREE.BufferGeometry {
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert()
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const index: number[] = []
  const v = new THREE.Vector3()
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !mats.includes((o.material as THREE.Material).name) || !keep(o)) return
    const m = inv.clone().multiply(o.matrixWorld)
    const nm = new THREE.Matrix3().getNormalMatrix(m)
    const g = o.geometry as THREE.BufferGeometry
    const base = pos.length / 3
    const p = g.getAttribute('position')
    const n = g.getAttribute('normal')
    const c = g.getAttribute('color')
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m)
      pos.push(v.x, v.y, v.z)
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize()
      nor.push(v.x, v.y, v.z)
      if (c) col.push(c.getX(i), c.getY(i), c.getZ(i))
      else col.push(1, 1, 1)
    }
    const idx = g.getIndex()
    if (idx) for (let i = 0; i < idx.count; i++) index.push(base + idx.getX(i))
    else for (let i = 0; i < p.count; i++) index.push(base + i)
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(index)
  return g
}

const under = (name: string) => (o: THREE.Object3D) => {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === name) return true
  return false
}

/** A plain stand-in, used for the moment before the model arrives and if it never does. */
export function blockCar() {
  const merge = (parts: THREE.BufferGeometry[]) => {
    const g = new THREE.Group()
    const m = new THREE.MeshBasicMaterial({ name: 'x' })
    for (const p of parts) g.add(new THREE.Mesh(p, m))
    const out = collect(g, ['x'], () => true)
    parts.forEach((p) => p.dispose())
    m.dispose()
    return out
  }
  const box = (l: number, h: number, w: number, x: number, y: number, z = 0) => new THREE.BoxGeometry(l, h, w).translate(x, y, z)
  const tyre = new THREE.CylinderGeometry(TYRE_R, TYRE_R, 0.32, 16).rotateX(Math.PI / 2)
  return {
    paint: merge([box(3, 0.32, 0.5, 1.2, 0.42), box(2.1, 0.4, 1.3, -0.8, 0.4), box(1.5, 0.35, 0.3, -1, 0.75), box(0.5, 0.06, 1.9, 2.7, 0.14)]),
    dark: merge([box(3.8, 0.08, 1.5, -0.3, 0.12), box(0.35, 0.5, 0.05, -2.4, 0.7, 0.5), box(0.35, 0.5, 0.05, -2.4, 0.7, -0.5)]),
    drs: merge([box(0.35, 0.05, 1, 0, 0)]),
    helmet: merge([new THREE.SphereGeometry(0.14, 12, 8).translate(0.16, 0.78, 0)]),
    tyre: merge([tyre]),
  }
}

/** Rubber with a ring in the tyre's compound colour. `uRing` drives rigs; instances use their own colour. */
function tyreMaterial(instanced: boolean) {
  const m = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.82, metalness: 0 })
  const ring = { value: new THREE.Color(0) }
  m.userData.ring = ring
  m.onBeforeCompile = (s) => {
    s.uniforms.uRing = ring
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHub; varying vec3 vRing; uniform vec3 uRing;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvHub = position; vRing = ${instanced ? 'instanceColor' : 'uRing'};`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHub; varying vec3 vRing;')
      .replace('#include <color_fragment>', /* glsl */ `
        float rr = length(vHub.xy), aa = max(fwidth(rr), 0.0015);
        float ring = smoothstep(0.272 - aa, 0.272, rr) * (1.0 - smoothstep(0.297, 0.297 + aa, rr));
        float arc = abs(fract(atan(vHub.y, vHub.x) / 3.14159) - 0.5);
        ring *= smoothstep(0.42, 0.40, arc);
        diffuseColor.rgb = mix(diffuseColor.rgb, vRing, ring);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vRing * ring * 0.35;')
  }
  m.customProgramCacheKey = () => `rp-tyre-${instanced}`
  return m
}

/** Number and code drawn on the bodywork, in our own type. */
function markings(look: CarLook): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 256
  const g = c.getContext('2d')
  if (g) {
    const light = look.colour.r * 0.3 + look.colour.g * 0.6 + look.colour.b * 0.1 < 0.32
    g.fillStyle = light ? '#ffffff' : '#0a0d11'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = 'italic 800 220px "Saira Condensed", "Arial Narrow", sans-serif'
    g.fillText(String(look.number), 205, 138, 380)
    g.fillText(look.code, 717, 138, 580)
  }
  const t = new THREE.CanvasTexture(c)
  t.flipY = false
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** One detailed car that can be handed from driver to driver. */
class Rig {
  readonly root: THREE.Object3D
  code = ''
  private readonly wheels: (THREE.Object3D | undefined)[]
  private readonly steer: (THREE.Object3D | undefined)[]
  private readonly flap: THREE.Object3D | undefined
  private readonly hands: THREE.Object3D | undefined
  private readonly column = new THREE.Vector3(1, 0, 0)
  private readonly links: THREE.Mesh[] = []
  private readonly paint: THREE.MeshPhysicalMaterial[] = []
  private readonly helmet: THREE.MeshPhysicalMaterial[] = []
  private readonly discs: THREE.MeshStandardMaterial[] = []
  private readonly tyre = tyreMaterial(false)
  private readonly decal = new THREE.MeshStandardMaterial({
    transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false,
  })
  private readonly own: THREE.Material[] = []

  constructor(model: THREE.Object3D) {
    this.root = model.clone(true)
    this.root.matrixAutoUpdate = false
    this.root.visible = false
    const node = (n: string) => this.root.getObjectByName(n)
    this.wheels = CORNERS.map((c) => node(`wheel_${c}`))
    this.steer = [node('steer_FL'), node('steer_FR')]
    this.flap = node('drs_flap')
    this.hands = node('steering_wheel')
    const axis = this.hands?.userData.axis as number[] | undefined
    if (axis) this.column.fromArray(axis).normalize()
    const swaps = new Map<string, THREE.Material>()
    const inHelmet = under('helmet')
    node('suspension_links')?.traverse((o) => {
      if (o instanceof THREE.Mesh && o.morphTargetDictionary) this.links.push(o)
    })
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      const src = o.material as THREE.MeshStandardMaterial
      const key = src.name + (src.name === 'paint' && inHelmet(o) ? ':helmet' : '')
      let mat = swaps.get(key)
      if (!mat) {
        if (src.name === 'tyre') mat = this.tyre
        else if (src.name === 'decal') mat = this.decal
        else mat = src.clone()
        swaps.set(key, mat)
        this.own.push(mat)
        if (src.name === 'paint') (key === 'paint' ? this.paint : this.helmet).push(mat as THREE.MeshPhysicalMaterial)
        if (src.name === 'brake_disc') this.discs.push(mat as THREE.MeshStandardMaterial)
      }
      o.material = mat
    })
    // Anisotropic carbon costs more than it shows at this size.
    for (const m of this.own) if (m instanceof THREE.MeshPhysicalMaterial) m.anisotropy = 0
  }

  dress(look: CarLook) {
    if (this.code === look.code) return
    this.code = look.code
    for (const m of this.paint) {
      m.color.copy(look.colour)
      m.roughness = 0.34
      m.metalness = 0.15
    }
    for (const m of this.helmet) m.color.copy(look.helmet)
    this.decal.map?.dispose()
    this.decal.map = markings(look)
    this.decal.needsUpdate = true
  }

  pose(c: CarState, frame: THREE.Matrix4, ring: THREE.Color) {
    this.root.matrix.copy(frame)
    this.root.matrixWorldNeedsUpdate = true
    for (const w of this.wheels) if (w) w.rotation.z = -c.spin
    for (const s of this.steer) if (s) s.rotation.y = c.steer
    if (this.flap) this.flap.rotation.z = FLAP_OPEN * c.drsOpen
    if (this.hands) this.hands.quaternion.setFromAxisAngle(this.column, c.steer * 3.2)
    for (const m of this.links) {
      const d = m.morphTargetDictionary
      if (!d || !m.morphTargetInfluences) continue
      for (const s of ['steer_FL', 'steer_FR']) if (d[s] !== undefined) m.morphTargetInfluences[d[s]] = c.steer / 0.35
    }
    for (const m of this.discs) m.emissiveIntensity = c.brake ? 3 * Math.min(1, c.v / 60) : 0
    ;(this.tyre.userData.ring as { value: THREE.Color }).value.copy(ring)
  }

  dispose() {
    this.decal.map?.dispose()
    for (const m of this.own) m.dispose()
  }
}

export class Fleet {
  readonly group = new THREE.Group()
  private readonly paint: THREE.InstancedMesh
  private readonly dark: THREE.InstancedMesh
  private readonly flap: THREE.InstancedMesh
  private readonly helmet: THREE.InstancedMesh
  private readonly tyre: THREE.InstancedMesh
  private readonly blob: THREE.InstancedMesh
  private readonly parts: THREE.InstancedMesh[]
  private hero: Rig | null = null
  private near: Rig[] = []
  private readonly models: THREE.Object3D[] = []
  readonly frames: THREE.Matrix4[]
  private readonly m1 = new THREE.Matrix4()
  private readonly m2 = new THREE.Matrix4()
  private readonly f = new THREE.Vector3()
  private readonly u = new THREE.Vector3()
  private readonly r = new THREE.Vector3()
  private readonly nearest: number[] = new Array(NEAR_RIGS).fill(-1)

  constructor(private readonly looks: CarLook[]) {
    const n = looks.length
    const b = blockCar()
    const paint = () => new THREE.MeshStandardMaterial({ roughness: 0.36, metalness: 0.15, vertexColors: true })
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, count = n, colour = true) => {
      const mesh = new THREE.InstancedMesh(g, m, count)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      if (colour) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3)
      mesh.frustumCulled = false
      this.group.add(mesh)
      return mesh
    }
    this.paint = inst(b.paint, paint())
    this.dark = inst(b.dark, new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.55, metalness: 0.2, vertexColors: true }), n, false)
    this.flap = inst(b.drs, paint())
    this.helmet = inst(b.helmet, paint())
    this.tyre = inst(b.tyre, tyreMaterial(true), n * 4)
    this.parts = [this.paint, this.dark, this.flap, this.helmet, this.tyre]
    // Contact shadow with a little of the team colour spilling out: seats the car, and finds it from the air.
    this.blob = inst(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
        vertexShader: `varying vec2 vP; varying vec3 vC; void main() { vP = uv * 2.0 - 1.0; vC = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec2 vP; varying vec3 vC;
          void main() {
            vec2 q = abs(vP) * vec2(4.3, 2.6);
            float d = length(max(q - vec2(2.3, 0.55), 0.0));
            float shade = 1.0 - smoothstep(0.0, 0.75, d);
            float spill = exp(-d * d / 0.9) * (1.0 - smoothstep(0.75, 1.0, max(abs(vP.x), abs(vP.y))));
            float a = max(shade * 0.92, spill * 0.3);
            gl_FragColor = vec4(vC * 0.2 * spill * (1.0 - shade), a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    )
    this.blob.renderOrder = 1
    this.frames = looks.map(() => new THREE.Matrix4())
  }

  /** Swap the stand-in for the real far model. */
  setFar(model: THREE.Object3D) {
    const helmet = under('helmet')
    const flap = under('drs_flap')
    const swap = (mesh: THREE.InstancedMesh, g: THREE.BufferGeometry) => {
      mesh.geometry.dispose()
      mesh.geometry = g
    }
    swap(this.paint, collect(model, ['paint'], (o) => !helmet(o) && !flap(o)))
    swap(this.dark, collect(model, ['dark', 'carbon', 'rain_light'], () => true))
    swap(this.helmet, collect(model, ['paint'], helmet))
    swap(this.flap, collect(model, ['paint'], flap).translate(-FLAP[0], -FLAP[1], 0))
    const w = collect(model, ['tyre'], under('wheel_RL'))
    swap(this.tyre, w.translate(1.8, -TYRE_R, 0.775))
    disposeTree(model)
  }

  setHero(model: THREE.Object3D) {
    if (this.hero) {
      this.group.remove(this.hero.root)
      this.hero.dispose()
    }
    this.models.push(model)
    this.hero = new Rig(model)
    this.group.add(this.hero.root)
  }

  setNear(model: THREE.Object3D) {
    if (!this.models.includes(model)) this.models.push(model)
    this.near = Array.from({ length: NEAR_RIGS }, () => new Rig(model))
    for (const r of this.near) this.group.add(r.root)
  }

  /** Redraw numbers once the web font is there. */
  refreshMarkings() {
    for (const r of [this.hero, ...this.near]) if (r) r.code = ''
  }

  /** Car frame: X forward, Y up, Z right, pitching with the hill and leaning on its springs. */
  private frame(c: CarState, calm: boolean, out: THREE.Matrix4) {
    const pitch = Math.atan(c.slope) + (calm ? 0 : THREE.MathUtils.clamp(c.a, -45, 15) * 0.00035)
    const cp = Math.cos(pitch)
    this.f.set(Math.sin(c.yaw) * cp, Math.sin(pitch), Math.cos(c.yaw) * cp)
    this.r.set(-Math.cos(c.yaw), 0, Math.sin(c.yaw))
    const roll = calm ? 0 : THREE.MathUtils.clamp(c.aLat, -45, 45) * 0.00045
    this.u.crossVectors(this.r, this.f)
    this.u.addScaledVector(this.r, roll).normalize()
    this.r.crossVectors(this.f, this.u)
    out.makeBasis(this.f, this.u, this.r).setPosition(c.x, c.y + 0.015, c.z)
  }

  update(cars: CarState[], rings: THREE.Color[], focus: number, cam: THREE.Vector3, calm: boolean, detail: number, ghost = -1) {
    // The two cars nearest the camera get full rigs.
    this.nearest.fill(-1)
    if (this.near.length) {
      let d0 = detail * detail
      let d1 = d0
      for (const c of cars) {
        if (!c.active || c.index === ghost || (this.hero && c.index === focus)) continue
        const d = (c.x - cam.x) ** 2 + (c.y - cam.y) ** 2 + (c.z - cam.z) ** 2
        if (d < d0) {
          d1 = d0
          this.nearest[1] = this.nearest[0]
          d0 = d
          this.nearest[0] = c.index
        } else if (d < d1) {
          d1 = d
          this.nearest[1] = c.index
        }
      }
      // Keep a car on the rig it already has, so nothing is repainted as two cars trade places.
      if (this.nearest[0] >= 0 && this.near[1]?.code === this.looks[this.nearest[0]].code) this.nearest.reverse()
    }
    for (const r of this.near) r.root.visible = false
    if (this.hero) this.hero.root.visible = false

    let n = 0
    let w = 0
    let b = 0
    for (const c of cars) {
      if (!c.active) continue
      const look = this.looks[c.index]
      const m = this.frames[c.index]
      this.frame(c, calm, m)
      this.m1.makeScale(8.6, 1, 5.2).setPosition(0, 0.02, 0)
      this.blob.setMatrixAt(b, this.m2.multiplyMatrices(m, this.m1))
      this.blob.setColorAt(b++, look.colour)
      if (c.index === ghost) continue // Drawn by ghost.ts.
      const slot = this.nearest.indexOf(c.index)
      const rig = c.index === focus && this.hero ? this.hero : slot >= 0 ? this.near[slot] : null
      if (rig) {
        rig.dress(look)
        rig.pose(c, m, rings[c.index])
        rig.root.visible = true
        continue
      }
      this.paint.setMatrixAt(n, m)
      this.paint.setColorAt(n, look.colour)
      this.dark.setMatrixAt(n, m)
      this.helmet.setMatrixAt(n, m)
      this.helmet.setColorAt(n, look.helmet)
      this.m1.makeRotationZ(FLAP_OPEN * c.drsOpen).setPosition(FLAP[0], FLAP[1], 0)
      this.flap.setMatrixAt(n, this.m2.multiplyMatrices(m, this.m1))
      this.flap.setColorAt(n, look.colour)
      n++
      for (const k of CORNERS) {
        const [x, z] = HUB[k]
        const front = k[0] === 'F'
        const steer = front ? c.steer : 0
        const off = front ? Math.sign(z) * KINGPIN : 0
        // Kingpin, then steer, then out to the hub, then spin.
        const cs = Math.cos(steer)
        const sn = Math.sin(steer)
        const cr = Math.cos(-c.spin)
        const sr = Math.sin(-c.spin)
        this.m1.set(
          cs * cr, -cs * sr, sn, x + sn * off,
          sr, cr, 0, TYRE_R,
          -sn * cr, sn * sr, cs, z - off + cs * off,
          0, 0, 0, 1,
        )
        this.tyre.setMatrixAt(w, this.m2.multiplyMatrices(m, this.m1))
        this.tyre.setColorAt(w++, rings[c.index])
      }
    }
    this.blob.count = b
    this.tyre.count = w
    this.paint.count = this.dark.count = this.flap.count = this.helmet.count = n
    this.blob.instanceMatrix.needsUpdate = true
    if (this.blob.instanceColor) this.blob.instanceColor.needsUpdate = true
    for (const p of this.parts) {
      p.visible = n > 0
      p.instanceMatrix.needsUpdate = true
      if (p.instanceColor) p.instanceColor.needsUpdate = true
    }
  }

  dispose() {
    this.hero?.dispose()
    for (const r of this.near) r.dispose()
    for (const m of this.models) disposeTree(m)
  }
}
