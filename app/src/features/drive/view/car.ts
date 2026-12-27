// The player's car: the replay's full rig, set down on the drawn road and then leaned on its springs without lifting its wheels.
// And the ghost: the replay's hollow car, made to get out of the way.
import * as THREE from 'three'
import { Fleet, collect, type CarLook } from '../../replay/onboard/cars'
import { Ghost } from '../../replay/onboard/ghost'
import { clamp, damp, lerp, smoothstep } from '../../replay/onboard/math'
import { newCarState, type CarState } from '../../replay/onboard/motion'
import { FOG_GLSL } from '../../replay/onboard/road'
import { newPathPoint, sampleArray, samplePath, type TrackModel } from '../../replay/onboard/track'
import type { CarSim, GhostKind, GhostPose } from '../core/types'
import { DUSK_GLSL, type DuskUniforms } from './dusk'
import { VERGE_FALL, groundY } from './ground'

/** Everything that moves with the springs. The rest (wheels, uprights, links) stays on the road. */
const SPRUNG = ['body', 'decals', 'drs_flap', 'helmet', 'rain_light', 'steering_wheel']
/** Model frame: X forward, Y up, Z right. FL FR RL RR. */
export const WHEEL_AT: readonly [number, number][] = [[1.8, -0.81], [1.8, 0.81], [-1.8, -0.775], [-1.8, 0.775]]
/** The body's lean, drawn larger than life so that weight moving can be read from behind the car. */
const LEAN = 1.6
/** A pale mark on the tyre wall, so its turning shows. Not a compound: this car has none. */
const BLACK = new THREE.Color(0)
const RING = new THREE.Color('#aab4be')
const f = new THREE.Vector3()
const r = new THREE.Vector3()
const u = new THREE.Vector3()
const road = newPathPoint()

/** Stand something on the ground at s, lat, facing yaw: X forward, Y up, Z right, tilted as the ground is. */
export function stand(m: TrackModel, x: number, y: number, z: number, s: number, lat: number, yaw: number, out: THREE.Matrix4) {
  samplePath(m, s, road)
  const half = lat < 0 ? sampleArray(m, m.halfL, s) : sampleArray(m, m.halfR, s)
  const fall = Math.abs(lat) > half ? -VERGE_FALL * Math.sign(lat) : 0
  const a = yaw - road.yaw
  const cs = Math.cos(a)
  const sn = Math.sin(a)
  // Slope of the ground along the car and across it.
  f.set(Math.sin(yaw), road.slope * cs - fall * sn, Math.cos(yaw)).normalize()
  r.set(-Math.cos(yaw), road.slope * sn + fall * cs, Math.sin(yaw))
  u.crossVectors(r, f).normalize()
  r.crossVectors(f, u)
  out.makeBasis(f, u, r).setPosition(x, y, z)
}

export class PlayerCar {
  readonly group: THREE.Group
  /** Where the wheels stand. */
  readonly frame = new THREE.Matrix4()
  private readonly fleet: Fleet
  private readonly state: CarState
  private readonly cars: CarState[]
  private readonly rings = [RING]
  private readonly sprung = new THREE.Group()
  private hero: THREE.Object3D | null = null
  private readonly bending: THREE.Material[] = []
  private readonly blob: THREE.InstancedMesh
  private readonly m1 = new THREE.Matrix4()
  private readonly m2 = new THREE.Matrix4()
  private pitch = 0
  private roll = 0
  /** Metres the patch under the car is thrown away from the sun. */
  readonly shadow = new THREE.Vector3()

  constructor(look: CarLook, private readonly track: TrackModel) {
    this.fleet = new Fleet([look])
    this.group = this.fleet.group
    this.state = newCarState(look.code, 0)
    this.state.active = true
    this.cars = [this.state]
    this.blob = this.group.children.find((o) => o.renderOrder === 1) as THREE.InstancedMesh
  }

  setModel(model: THREE.Object3D) {
    this.fleet.setHero(model)
    const hero = (this.hero = this.group.children[this.group.children.length - 1])
    this.sprung.clear()
    for (const n of SPRUNG) {
      const o = hero.getObjectByName(n)
      if (o) this.sprung.add(o)
    }
    hero.add(this.sprung)
    // Always in the middle of the picture, so never worth testing.
    hero.traverse((o) => (o.frustumCulled = false))
    // The links bend and the body does not. Sharing one material made three.js work its shader out again on every frame.
    for (const m of this.bending) m.dispose()
    this.bending.length = 0
    hero.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.morphTargetInfluences) return
      const m = (o.material as THREE.Material).clone()
      o.material = m
      this.bending.push(m)
    })
  }

  refreshMarkings() {
    this.fleet.refreshMarkings()
  }

  update(car: Readonly<CarSim>, cam: THREE.Vector3, dt: number, cut: boolean, calm: boolean) {
    const { track, state: c, frame } = this
    const g = groundY(track, car.s, car.lat)
    // Physics and drawing agree to a few centimetres; the drawn road wins, so the tyres always touch it.
    const y = Math.abs(car.y - g) < 0.6 ? g : car.y
    stand(track, car.x, y + 0.012, car.z, car.s, car.lat, car.yaw, frame)
    c.x = car.x
    c.y = y
    c.z = car.z
    c.yaw = car.yaw
    c.slope = 0
    c.v = Math.abs(car.v)
    c.steer = car.steer
    c.spin = car.spin
    c.brake = car.brake > 0.04
    c.drsOpen = car.drsOpen
    this.fleet.update(this.cars, this.rings, 0, cam, true, 0)

    this.m1.makeScale(8.6, 1, 5.2).setPosition(0, 0.02, 0)
    this.m2.multiplyMatrices(frame, this.m1)
    const at = this.m2.elements
    at[12] += this.shadow.x
    at[14] += this.shadow.z
    this.blob.setMatrixAt(0, this.m2)
    // A plain shadow: at this distance the replay's spill of paint reads as a light under the car.
    this.blob.setColorAt(0, BLACK)
    this.fleet.frames[0].copy(frame)
    if (!this.hero) return
    this.hero.matrix.copy(frame)
    // What is left of the body's attitude once the slope of the ground is taken out.
    samplePath(track, car.s, road)
    const rel = car.yaw - road.yaw
    const pitch = calm ? 0 : clamp((car.pitch - Math.atan(road.slope * Math.cos(rel))) * LEAN, -0.038, 0.038)
    const roll = calm ? 0 : clamp((car.roll - Math.atan(road.slope * Math.sin(rel))) * LEAN, -0.055, 0.055)
    this.pitch = cut ? pitch : damp(this.pitch, pitch, 0.03, dt)
    this.roll = cut ? roll : damp(this.roll, roll, 0.03, dt)
    // Model axes: turning about +Z lifts the nose; about +X drops the right side, so a lean to the left is negative.
    this.sprung.rotation.set(-this.roll, 0, this.pitch)
  }

  dispose() {
    this.fleet.dispose()
  }
}

export interface GhostScreen {
  /** CSS pixels in the view. */
  x: number
  y: number
  /** On screen and in front of the camera. */
  visible: boolean
  /** Metres from the player's car. */
  distance: number
  /** 0..1, how solid it is drawn. */
  fade: number
}

/** How much of the ghost to show when it is `ahead` metres along and `aside` metres across from the car: 0 gone, 1 all of it. */
export function ghostRoom(ahead: number, aside: number, self: boolean): number {
  const over = Math.hypot(ahead / 6.2, aside / 2.2)
  const clear = lerp(self ? 0 : 0.07, 1, smoothstep(self ? 0.85 : 0.75, self ? 1.9 : 1.7, over))
  if (!self || ahead < 0) return clear
  // Just in front it stands exactly where the driver is looking: thin there, all there again by 22 metres or a car's width aside.
  const front = (1 - smoothstep(9, 22, ahead)) * (1 - smoothstep(1.6, 3.4, Math.abs(aside)))
  return clear * (1 - 0.35 * front)
}

export class GhostCar {
  readonly group: THREE.Group
  readonly screen: GhostScreen = { x: 0, y: 0, visible: false, distance: 0, fade: 0 }
  readonly at = newPathPoint()
  readonly frame = new THREE.Matrix4()
  private readonly ghost: Ghost
  private readonly skin: THREE.ShaderMaterial
  private readonly fade = { value: 0 }
  private readonly self = { value: 0 }
  private readonly v = new THREE.Vector3()
  private readonly meshes: THREE.Mesh[]
  private whole: THREE.BufferGeometry | null = null
  private clean: THREE.BufferGeometry | null = null
  private drift = 0
  private lastS = 0
  private lastLat = 0

  constructor(color: string, u: DuskUniforms, private readonly track: TrackModel, kind: GhostKind = 'driver') {
    this.ghost = new Ghost(color, u)
    this.group = this.ghost.group
    this.meshes = this.group.children as THREE.Mesh[]
    this.skin = this.meshes[1].material as THREE.ShaderMaterial
    this.skin.vertexShader = leaningRungs(this.skin.vertexShader)
    this.skin.uniforms.uFade = this.fade
    this.skin.uniforms.uSelf = this.self
    this.skin.fragmentShader = ghostShader(this.skin.fragmentShader)
    this.group.visible = false
    this.setKind(kind)
  }

  setModel(model: THREE.Object3D) {
    this.ghost.setModel(model)
    this.whole = this.meshes[0].geometry
    this.clean?.dispose()
    // Your own lap is bodywork and tyres only: no wishbones or wheel nuts to look at.
    this.clean = collect(model, ['paint', 'tyre'], () => true)
    this.dress()
  }

  private dress() {
    const g = this.self.value > 0.5 ? this.clean : this.whole
    if (g) for (const m of this.meshes) m.geometry = g
  }

  /** The shape not being worn is in no scene, so nobody else will clear it away. */
  dispose() {
    this.whole?.dispose()
    this.clean?.dispose()
  }

  setColor(hex: string) {
    ;(this.skin.uniforms.uTone.value as THREE.Color).set(hex)
  }

  /** One shader draws both and both shapes are ready, so changing over costs nothing. */
  setKind(k: GhostKind) {
    this.self.value = k === 'self' ? 1 : 0
    this.dress()
  }

  update(g: GhostPose | null, car: Readonly<CarSim>, camera: THREE.PerspectiveCamera, onboard: boolean, dt: number, w: number, h: number) {
    const { screen, track, at } = this
    if (!g) {
      this.group.visible = false
      screen.visible = false
      screen.distance = 0
      this.drift = 0
      this.lastS = -1e6
      this.fade.value = screen.fade = 0
      return
    }
    // It turns its nose a little as it moves across the road.
    const ds = g.s - this.lastS
    const dl = g.lat - this.lastLat
    if (ds > 0.05 && ds < 12) this.drift = damp(this.drift, clamp(-Math.atan2(dl, ds), -0.2, 0.2), 0.12, dt)
    else if (ds < 0 || ds >= 12) this.drift = 0
    this.lastS = g.s
    this.lastLat = g.lat
    samplePath(track, g.s, at)
    at.x -= Math.cos(at.yaw) * g.lat
    at.z += Math.sin(at.yaw) * g.lat
    at.y = groundY(track, g.s, g.lat)
    at.yaw += this.drift
    stand(track, at.x, at.y + 0.012, at.z, g.s, g.lat, at.yaw, this.frame)

    const dx = at.x - car.x
    const dz = at.z - car.z
    screen.distance = Math.hypot(dx, dz)
    const self = this.self.value > 0.5
    const sn = Math.sin(car.yaw)
    const cs = Math.cos(car.yaw)
    const near = Math.hypot(at.x - camera.position.x, at.y + 0.6 - camera.position.y, at.z - camera.position.z)
    const lens = onboard ? lerp(self ? 0 : 0.12, 1, smoothstep(5, self ? 20 : 16, near)) : smoothstep(3.4, 8.5, near)
    const clear = ghostRoom(dx * sn + dz * cs, -dx * cs + dz * sn, self) * lens
    // Quick to clear the view, slower to come back.
    this.fade.value = damp(this.fade.value, clear, clear < this.fade.value ? 0.05 : 0.22, dt)
    screen.fade = this.fade.value

    this.v.set(at.x, at.y + 1.25, at.z).project(camera)
    screen.x = (this.v.x * 0.5 + 0.5) * w
    screen.y = (0.5 - this.v.y * 0.5) * h
    screen.visible = this.v.z < 1 && Math.abs(this.v.x) < 1 && Math.abs(this.v.y) < 1
    this.ghost.pose(this.frame, this.fade.value > 0.02)
  }
}

/** From behind, bands square across the car cannot be seen. These lean, so they show from every side. */
export const leaningRungs = (src: string) => src.replace('vX = position.x;', 'vX = position.x + position.y * 1.5;')

/**
 * Give the replay's ghost a fade, and a second look. A real driver's car keeps the replay's rungs. Your own earlier lap has
 * none: a clear body, its outline drawn in light, so the road, the kerb and the apex all show through it.
 */
export function ghostShader(src: string): string {
  return src
    .replace(FOG_GLSL, () => DUSK_GLSL)
    .replace('mix(0.16, 0.42,', () => 'mix(0.05, 0.66,')
    .replace('uniform vec3 uTone;', () => 'uniform vec3 uTone; uniform float uFade; uniform float uSelf;')
    .replace('#include <tonemapping_fragment>', () => /* glsl */ `if (uSelf > 0.5) {
            float off = smoothstep(16.0, 60.0, d);
            float edge = pow(1.0 - abs(dot(normalize(vN), vE / d)), 2.4);
            vec3 s1 = mix(uTone, vec3(1.0), 0.35 * edge) * (0.75 + 1.35 * edge + 0.75 * off);
            gl_FragColor = vec4(fogged(s1, d * 0.3), clamp(0.15 + 0.85 * edge + 0.75 * off, 0.0, 0.98));
          }
          gl_FragColor.a *= uFade * 0.85;
#include <tonemapping_fragment>`)
}
