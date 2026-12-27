// The drive view: the replay's circuit, lit for driving, with one free car on it. Draws exactly when asked and never otherwise.
import * as THREE from 'three'
import { REAR_LIGHT, disposeTree, loadModel } from '../../replay/onboard/cars'
import { clamp, damp, fitFov, mod, smoothstep } from '../../replay/onboard/math'
import { Road } from '../../replay/onboard/road'
import { Glow, buildGantry, buildGarages, buildGridBoxes, buildTerrain } from '../../replay/onboard/scenery'
import { newPathPoint, sampleArray, samplePath, type TrackModel } from '../../replay/onboard/track'
import type { CarSim, CoachLevel, CoachNow, CoachPlan, DriveCamera, DriveView, GhostKind, GhostPose, LoadedTrack, Verdict, ViewOptions } from '../core/types'
import { DriveCam } from './camera'
import { CoachLive, lineOfPlan, paintPlan } from './coachLine'
import { dayGlsl, dayRig, dayUniforms, toDay } from './day'
import { GhostCar, PlayerCar, type GhostScreen } from './car'
import { DUSK_GLSL, aimEye, buildSky, duskUniforms, lightRig, type DuskUniforms } from './dusk'
import { Effects } from './effects'
import { FIRE_AT, Flourish } from './flourish'
import { identityOf, type DayLight } from './identity'
import { buildTown, planTown } from './town'
import { buildLandmarks, planLandmarks } from './landmarks'
import { buildPlants, planTrees } from './trees'
import { buildProps, planStands, planStreetLamps } from './props'
import { addLat, bakeShade, type Shade } from './shade'
import { buildTunnel, exposureAt, insideAt, type Tunnel } from './tunnel'
import { Shore, buildBoats, buildQuay, buildWater, planBoats, shapeGround } from './water'
import { buildLine, type LineModel } from './line'
import { CoachMarks } from './marks'
import { MAST_H, lampLight, planWorld, seedOf, type Placed } from './plan'
import { RoadPaint, sideStrip } from './roadPaint'
import { Signs } from './signs'
import { Streaks } from './streaks'
import { buildBridgeUnderside, buildFence, buildWalls } from './walls'
import { Heights, buildBanks, buildKit, buildTrees, lightGantry, lightGarages, paintGround, trimGarages } from './world'

/** The browser cannot draw 3D, or lost the ability while drawing. */
export class DriveViewError extends Error {
  constructor(readonly kind: 'webgl-unavailable' | 'webgl-lost', cause?: unknown) {
    super(`This browser cannot show the 3D view${cause instanceof Error ? `: ${cause.message}` : ''}`)
    this.name = 'DriveViewError'
  }
}

/** Beyond the contract: useful to the page, safe to ignore. */
export interface DriveViewExtras {
  /** The car model is in and every shader is built. Wait for this before a countdown. Never rejects. */
  readonly ready: Promise<void>
  /** Where the ghost is on screen, for a label. Updated by render. */
  readonly ghostScreen: Readonly<GhostScreen>
  /** Racing line on the road, off by default. Arrows, turning solid red where the car must already be braking. */
  setGuide(on: boolean): void
  setCalm(calm: boolean): void
  /** 0 to 5 red lamps on the gantry. */
  setStartLights(n: number): void
  /** The graphics chip was taken away. Build a new view to go on. */
  onLost: (e: DriveViewError) => void
}

const LAMPS = 5
/** After the start lamps and the masts: two for the car's rear light, two for the ghost. */
const CAR_GLOWS = 4
const FOG_K = 0.00125
/** From the first straight to the glow in the sky, so a lap begins looking towards the light but not into it. */
const GLOW_AT = 0.55

export class DriveStage implements DriveView, DriveViewExtras {
  readonly stats = { cpuMs: 0, dpr: 1, calls: 0, triangles: 0 }
  readonly ready: Promise<void>
  onLost: (e: DriveViewError) => void = () => undefined
  readonly line: LineModel
  readonly cam: DriveCam

  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.22, 5000)
  private readonly track: TrackModel
  private readonly day: DayLight | null
  private tunnels: Tunnel[] = []
  private readonly sun = new THREE.DirectionalLight(0xffc49c, 0.7)
  private readonly lampsCalm = { value: 0 }
  private readonly skyFill = new THREE.Color(0xcfe0f5)
  private readonly lampFill = new THREE.Color(0xffc890)
  /** Seconds left of easing the exposure after a jump. */
  private settling = 0
  private shade: Shade | null = null
  /** How much sun is on the car, eased; and where its shadow falls in full sun. */
  private sunOnCar = 1
  private readonly cast = new THREE.Vector3()
  private readonly u: DuskUniforms
  private readonly env: THREE.WebGLRenderTarget
  private readonly sky: THREE.Mesh
  private readonly road: Road
  private readonly paint: RoadPaint
  private readonly signs: Signs
  private readonly marks: CoachMarks
  private plan: CoachPlan | null = null
  private level: CoachLevel = 'off'
  private planned: LineModel | null = null
  private live: CoachLive | null = null
  private now: Readonly<CoachNow> | null = null
  /** Each 0..1 and gliding: the coach's line, its marks, and "how much" rather than only "when". */
  private coachLine = 0
  private coachMarks = 0
  private coachFull = 1
  private readonly glow: Glow
  private readonly glowAt: number
  private readonly lamps: THREE.Vector3[]
  private readonly car: PlayerCar
  private readonly ghost: GhostCar
  private readonly effects: Effects
  private readonly streaks = new Streaks()
  private readonly flourish: Flourish
  private readonly masts: Placed[]
  private readonly lamp: Float32Array
  private readonly flood = new THREE.DirectionalLight(0xfff6e6, 1)
  private readonly halo = new THREE.Color()
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ')
  private finer: THREE.Object3D | null = null
  private mode: DriveCamera
  private calm: boolean
  private guide = 0
  private kind: GhostKind
  private guideOn = false
  private lit = 0
  private w = 1
  private h = 1
  private dpr = 1
  private slow = 0
  private run = 0
  private lastWall = 0
  private disposed = false

  constructor(host: HTMLElement, t: LoadedTrack, o: ViewOptions) {
    const canvas = document.createElement('canvas')
    canvas.className = 'dr-canvas'
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.cssText = 'display:block;width:100%;height:100%'
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    } catch (e) {
      throw new DriveViewError('webgl-unavailable', e)
    }
    host.append(canvas)
    canvas.addEventListener('webglcontextlost', this.lost)
    const r = this.renderer
    r.toneMapping = THREE.NeutralToneMapping
    r.toneMappingExposure = 1.2

    const track = (this.track = t.model)
    const data = t.file.track
    this.mode = o.camera
    this.calm = o.calm
    this.kind = o.ghostKind ?? 'driver'
    this.line = buildLine(track, t.file.racingLine, data.corners)
    this.cam = new DriveCam(track, o.camera)
    const seed = seedOf(t.file.raceId)
    const identity = identityOf(t.file.raceId)
    const day = (this.day = (identity?.light === 'day' && identity.day) || null)
    const u = (this.u = duskUniforms(track.yaw[0] + GLOW_AT, FOG_K))
    if (day) dayUniforms(u, day)

    const pm = new THREE.PMREMGenerator(r)
    const studio = day ? dayRig(day) : lightRig(track.yaw[0] + GLOW_AT)
    this.env = pm.fromScene(studio, 0.03)
    disposeTree(studio)
    pm.dispose()
    this.scene.environment = this.env.texture
    this.scene.environmentIntensity = 0.62
    const low = this.sun
    low.position.set(u.uSun.value.x, 0.3, u.uSun.value.z)
    this.flood.position.set(-0.3, 1, 0.2)
    this.scene.add(low, this.flood)
    if (day) {
      // The sun where it was the warm glow, the sky where it was the floodlight.
      r.toneMappingExposure = day.exposure
      this.scene.environmentIntensity = 0.8
      low.color.set(0xfff0d8)
      low.intensity = 2.6
      low.position.copy(u.uSun.value)
      this.flood.color.set(0xcfe0f5)
      this.flood.intensity = 0.5
    }

    const ground = buildTerrain(track, u)
    const shore = identity?.water ? new Shore(track, identity.water) : null
    if (identity) shapeGround(ground, track, identity, shore)
    const heights = new Heights(ground)
    const plan = planWorld(track, this.line, seed, heights.at, identity)
    paintGround(ground, u, heights.shade(plan.trees))
    this.masts = plan.masts
    this.lamp = lampLight(track, plan.masts)
    // A paved circuit has no gravel: those two channels carry how far the walls are, for the paving to end against.
    const beside = identity?.verge
      ? [track.vergeL.map((v) => v / 20), track.vergeR.map((v) => v / 20)]
      : [plan.gravelL, plan.gravelR]
    const side = sideStrip(track, this.line, beside[0], beside[1], this.lamp)

    this.sky = buildSky(u, seed)
    this.road = new Road(track, u)
    this.paint = new RoadPaint(this.road, track, this.line, u, side, identity?.verge)
    this.signs = new Signs(track, this.line, u, identity?.boards)
    const walls = buildWalls(track, u, side, identity?.walls)
    this.marks = new CoachMarks(track, u)
    const kit = buildKit(u, plan.masts, plan.stands, plan.posts)
    this.scene.add(
      this.sky, ground, this.road.group, ...walls, this.signs.mesh,
      kit.masts, kit.stands, kit.posts, this.streaks.lines,
    )
    if (plan.trees.length) this.scene.add(buildTrees(u, plan.trees))
    let garages = buildGarages(track, u)
    if (garages && !trimGarages(garages, track)) {
      disposeTree(garages)
      garages = null
    }
    if (garages) lightGarages(garages, u)
    for (const part of [buildBridgeUnderside(track, u), garages, buildBanks(track, u, heights.at, plan.clear, identity?.bank), buildFence(track, u, plan)]) if (part) this.scene.add(part)
    this.tunnels = identity?.tunnels ?? []
    if (identity) {
      const light = day ? dayGlsl(day, this.tunnels) : DUSK_GLSL
      if (identity.water && shore) {
        this.scene.add(
          buildWater(u, identity.water, shore, light), buildQuay(u, identity.water, shore, light, this.tunnels),
          ...buildBoats(u, planBoats(track, identity.water, shore, seed), identity.water.y, light),
        )
      }
      // What has a place of its own goes in first; the town is fitted round it, and the trees round both.
      const landmarks = planLandmarks(track, identity, heights.at)
      const stands = planStands(track, identity, plan.clear)
      const blocks = identity.town ? planTown(track, this.line, identity, plan.clear, heights.at, shore, seed, [...landmarks, ...stands]) : []
      const plants = identity.trees ? planTrees(track, this.line, identity, plan.clear, heights.at, shore, [...landmarks, ...stands, ...blocks], seed) : []
      const lamps = planStreetLamps(track, this.line, identity, plan.clear)
      if (identity.town) this.scene.add(buildTown(u, blocks, identity.town.palette, light))
      if (landmarks.length) this.scene.add(buildLandmarks(u, landmarks, light))
      if (stands.length || lamps.length) this.scene.add(buildProps(u, stands, lamps, identity.lamps?.high ?? 8, light))
      if (plants.length) this.scene.add(buildPlants(u, plants, light))
      if (day?.shade) {
        this.shade = bakeShade(track, u.uSun.value, [...landmarks, ...stands, ...blocks], plants)
        for (const w of walls) addLat(w, track)
      }
      if (this.tunnels.length) this.scene.add(...buildTunnel(u, track, this.tunnels, light, this.lampsCalm))
    }
    // Twenty boxes, eight metres apart, either side of the road: how any grid is painted. Nobody's place is implied.
    const width = Math.min(track.halfL[0], track.halfR[0])
    this.scene.add(buildGridBoxes(track, Array.from({ length: 20 }, (_, i) => ({ dist: -6 - i * 8, lat: (i % 2 ? 1 : -1) * width * 0.45 }))))
    const gantry = buildGantry(track, 12)
    this.lamps = gantry.lamps
    lightGantry(gantry.group, u, track)
    this.scene.add(gantry.group)
    // Solid things first and nearest first: the car, the road, then what they hide.
    ground.renderOrder = 3

    this.car = new PlayerCar({ code: o.code, number: o.number, colour: bodyColour(o.color), helmet: new THREE.Color(0xf2f5f7) }, track)
    this.ghost = new GhostCar(o.ghostColor, u, track, o.ghostKind)
    this.halo.set(o.ghostColor)
    this.effects = new Effects(track, u)
    this.scene.add(this.car.group, this.ghost.group, this.effects.marks, this.effects.points, this.marks.mesh)

    // Sparks go up from behind the walls, never from the road.
    const p = newPathPoint()
    this.flourish = new Flourish(u, track, FIRE_AT.map(({ s, side: q }) => {
      samplePath(track, s, p)
      const lat = q * (sampleArray(track, q < 0 ? track.vergeL : track.vergeR, s) + 0.8)
      return { x: p.x - Math.cos(p.yaw) * lat, y: p.y, z: p.z + Math.sin(p.yaw) * lat, yaw: p.yaw, s, lat }
    }))

    this.glowAt = LAMPS + plan.masts.length
    this.glow = new Glow(this.glowAt + CAR_GLOWS, u)
    this.scene.add(this.glow.points)

    if (day) {
      const sun = u.uSun.value
      this.cast.set(-sun.x, 0, -sun.z).normalize().multiplyScalar(0.5)
      this.car.shadow.copy(this.cast)
      this.streaks.most = 0.12
      this.effects.sparkCover = 0.8
      this.effects.smoke.splice(0, 3, 0.79, 0.776, 0.749)
      this.effects.dust.splice(0, 3, 0.74, 0.7, 0.62)
      const { missing } = toDay(this.scene, day, this.tunnels, { shade: this.shade ?? undefined, kerbRed: identity?.verge?.kerbRed, rock: identity?.rock, sky: identity?.sky })
      if (missing.length) console.warn('A shader has changed; some of the daylight is missing', missing)
    }

    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.resize(host.clientWidth || 1, host.clientHeight || 1)
    void document.fonts?.load('800 92px "Saira Condensed"').then(() => {
      if (this.disposed) return
      this.signs.redraw()
      this.car.refreshMarkings()
    }, () => undefined)
    this.ready = this.loadCars()
  }

  private async loadCars() {
    try {
      const mobile = await loadModel('mobile')
      if (this.disposed) return disposeTree(mobile)
      this.ghost.setModel(mobile)
      this.car.setModel(mobile)
      await this.warm()
      if (this.disposed || this.w < 900 || window.matchMedia('(pointer: coarse)').matches) return
      const high = await loadModel('high')
      if (this.disposed) return disposeTree(high)
      // Fitted when the car is next standing still or cut to, so it never costs a frame at speed.
      this.finer = high
    } catch (e) {
      if (!this.disposed) console.warn('3D car model did not load', e)
    }
  }

  /** Build every shader now, including those for things not on screen yet. */
  private async warm() {
    const r = this.renderer
    const show = () => {
      this.ghost.group.visible = this.marks.mesh.visible = true
      this.car.group.traverse((o) => (o.visible = true))
    }
    show()
    await r.compileAsync(this.scene, this.camera)
    if (this.disposed) return
    // Compiled is not yet drawn: the first draw of each thing also sends its shape and pictures to the chip. Do that now, for
    // everything at once, in one pixel of a corner.
    const culled: THREE.Object3D[] = []
    this.scene.traverse((o) => {
      if (o.frustumCulled) culled.push(o)
      o.frustumCulled = false
    })
    show()
    r.setViewport(0, 0, 1, 1)
    for (const k of ['driver', 'self'] as const) {
      this.ghost.setKind(k)
      r.render(this.scene, this.camera)
    }
    this.ghost.setKind(this.kind)
    r.setViewport(0, 0, this.w, this.h)
    for (const o of culled) o.frustumCulled = true
    this.ghost.group.visible = false
  }

  private readonly lost = (e: Event) => {
    e.preventDefault()
    if (!this.disposed) this.onLost(new DriveViewError('webgl-lost'))
  }

  get ghostScreen(): Readonly<GhostScreen> {
    return this.ghost.screen
  }

  setCamera(c: DriveCamera) {
    this.mode = c
    this.cam.setMode(c)
  }

  setGhostKind(k: GhostKind) {
    this.kind = k
    this.ghost.setKind(k)
  }

  lapFlash(v: Verdict) {
    this.flourish.start(v)
  }

  setGhostColor(hex: string) {
    this.ghost.setColor(hex)
    this.halo.set(hex)
  }

  /** The racing line switch says whether a line is painted; the level says how much it tells, and whether there are marks. */
  setCoach(plan: CoachPlan | null, level: CoachLevel) {
    this.level = plan ? level : 'off'
    if (plan && plan !== this.plan) {
      this.live = new CoachLive(plan, this.track.length)
      this.planned = lineOfPlan(this.track, this.line, plan)
      this.paint.setPlan(paintPlan(this.track, plan))
      this.marks.setPlan(plan)
    }
    if (plan) this.plan = plan
    this.signs.setLine(this.level === 'off' || !this.planned ? this.line : this.planned)
  }

  coachNow(now: Readonly<CoachNow> | null) {
    this.now = now
  }

  setGuide(on: boolean) {
    this.guideOn = on
  }

  setCalm(calm: boolean) {
    this.calm = calm
  }

  setStartLights(n: number) {
    this.lit = n
  }

  resize(w: number, h: number) {
    if (w < 2 || h < 2) return
    this.w = w
    this.h = h
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.glow.uniforms.uHalfH.value = this.effects.uniforms.uHalfH.value = (h * this.dpr) / 2
  }

  /** Drop the resolution a step when frames keep running long. */
  private watchPace(wall: number) {
    const real = (wall - this.lastWall) / 1000
    this.lastWall = wall
    // A pause or a hidden tab says nothing about the graphics.
    if (real > 0.25) {
      this.run = 0
      return
    }
    if (++this.run < 45) return
    this.slow = damp(this.slow, real > 0.0215 ? 1 : 0, 0.8, real)
    if (this.slow > 0.7 && this.dpr > 1) {
      this.dpr = Math.max(1, this.dpr - 0.34)
      this.slow = 0
      this.run = 0
      this.resize(this.w, this.h)
    }
  }

  render(car: Readonly<CarSim>, ghost: GhostPose | null, dt: number) {
    if (this.disposed) return
    const wall = performance.now()
    this.watchPace(wall)
    const { camera, cam, track } = this
    const step = clamp(dt, 0, 0.1)
    const pose = cam.update(car, step, this.calm)
    if (cam.cutNow) {
      this.effects.cut()
      this.flourish.stop()
    }
    if (this.finer && (cam.cutNow || Math.abs(car.v) < 1)) {
      this.car.setModel(this.finer)
      this.finer = null
    }

    camera.position.set(pose.x, pose.y, pose.z)
    // The camera looks down -Z, so its heading is the track's turned half way round.
    this.euler.set(pose.pitch, pose.yaw + Math.PI, pose.roll)
    camera.quaternion.setFromEuler(this.euler)
    camera.fov = fitFov(pose.fov, camera.aspect, 54)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    this.sky.position.copy(camera.position)
    aimEye(this.u.uEye.value, camera, this.w * this.dpr, this.h * this.dpr)

    this.road.uniforms.uCar.value.set(mod(car.s, track.length), car.lat)
    const on = this.level !== 'off'
    this.guide = settle(this.guide, this.guideOn && !on ? 1 : 0, step)
    this.coachLine = settle(this.coachLine, this.guideOn && on ? 1 : 0, step)
    this.coachMarks = settle(this.coachMarks, this.level === 'full' ? 1 : 0, step)
    if (on) this.coachFull = settle(this.coachFull, this.level === 'full' ? 1 : 0, step)
    this.live?.update(on ? this.now : null, car.s, Math.max(0, car.v), step, cam.cutNow)
    const shown = this.live && this.coachLine + this.coachMarks > 0 ? this.live : null
    const marks = shown ? this.coachMarks * shown.on : 0
    this.paint.set(this.guide, Math.max(0, car.v))
    this.paint.setCoach(shown, this.coachLine, marks, this.coachFull)
    this.marks.update(shown, car.s, marks)
    if (!this.day) this.flood.intensity = 0.35 + 1.5 * sampleArray(track, this.lamp, car.s)
    else this.roofed(car.s, car.lat, step)
    this.streaks.update(car, this.calm)
    this.flourish.update(step, this.calm, this.effects)

    this.car.update(car, camera.position, step, cam.cutNow, this.calm)
    this.ghost.update(ghost, car, camera, this.mode === 'onboard', step, this.w, this.h)
    this.effects.update(car, this.car.frame, step, this.calm)
    this.lights(car, ghost)

    this.renderer.render(this.scene, camera)
    this.stats.dpr = this.dpr
    this.stats.calls = this.renderer.info.render.calls
    this.stats.triangles = this.renderer.info.render.triangles
    this.stats.cpuMs = performance.now() - wall
  }

  /** In daylight: what a roof overhead does to the car's light and the exposure. Only numbers are set. */
  private roofed(at: number, lat: number, dt: number) {
    const day = this.day!
    const s = mod(at, this.track.length)
    const k = insideAt(this.tunnels, s)
    // Buildings' shade, taken off the sun alone; slower when calm.
    const lit = this.shade ? this.shade.at(s, lat) : 1
    this.sunOnCar = this.cam.cutNow ? lit : damp(this.sunOnCar, lit, this.calm ? 0.5 : 0.15, dt)
    this.sun.intensity = 2.6 * (1 - k) * this.sunOnCar
    // In shade or under the roof the patch under the car returns to the middle.
    this.car.shadow.copy(this.cast).multiplyScalar(this.sunOnCar * (1 - k))
    this.flood.intensity = 0.5 + 0.6 * k
    this.flood.color.lerpColors(this.skyFill, this.lampFill, k)
    this.scene.environmentIntensity = 0.8 - 0.5 * k
    this.lampsCalm.value = this.calm ? 1 : 0
    const want = exposureAt(this.tunnels, s, day.exposure, this.calm)
    if (this.cam.cutNow) this.settling = 0.3
    this.settling = Math.max(0, this.settling - dt)
    const r = this.renderer
    r.toneMappingExposure = this.settling > 0 ? damp(r.toneMappingExposure, want, 0.08, dt) : want
  }

  private lights(car: Readonly<CarSim>, ghost: GhostPose | null) {
    const { glow, camera } = this
    // A lamp has more to shine against in daylight.
    const bright = this.day ? 1.6 : 1
    for (let i = 0; i < LAMPS; i++) {
      const l = this.lamps[i]
      glow.set(i, l.x, l.y, l.z, i < this.lit ? 2.4 : 0, 1.6 * bright, 0.05 * bright, 0.03 * bright)
    }
    const fl = this.u.uFlash.value
    for (let i = 0; i < this.masts.length; i++) {
      const p = this.masts[i]
      const a = this.flourish.at(p.s)
      glow.set(LAMPS + i, p.x, p.y + MAST_H - 0.9, p.z, 7 + 7 * a, 0.62 + (fl.x * 1.5 - 0.62) * a, 0.58 + (fl.y * 1.5 - 0.58) * a, 0.47 + (fl.z * 1.5 - 0.47) * a)
    }
    let k = this.glowAt
    const e = this.car.frame.elements
    const b = smoothstep(0.03, 0.5, car.brake)
    const p = camera.position
    const behind = (p.x - e[12]) * e[0] + (p.y - e[13]) * e[1] + (p.z - e[14]) * e[2] < 0
    // The player's own is six metres away: less, in daylight, or it smears pink over the pale car.
    const own = this.day ? 0.4 : 1
    const lamp = (up: number, size: number, power: number) => {
      const lx = REAR_LIGHT[0]
      const ly = REAR_LIGHT[1] + up
      glow.set(k++, e[0] * lx + e[4] * ly + e[12], e[1] * lx + e[5] * ly + e[13], e[2] * lx + e[6] * ly + e[14], behind ? size : 0, 1.5 * power * own, 0.05 * power * own, 0.035 * power * own)
    }
    lamp(0, 0.45 + 0.65 * b, 0.12 + 0.95 * b)
    lamp(0.52, 0.5 * b, 0.75 * b)

    const g = this.ghost
    const a = ghost ? g.screen.fade : 0
    const far = ghost ? smoothstep(45, 260, Math.hypot(g.at.x - p.x, g.at.z - p.z)) : 0
    glow.set(k++, g.at.x, g.at.y + 0.7, g.at.z, far * 8 * a, this.halo.r * 0.7, this.halo.g * 0.7, this.halo.b * 0.7)
    // It shows its brake light too: the most useful thing it can tell you.
    const f = g.frame.elements
    const [rx, ry] = REAR_LIGHT
    glow.set(k, f[0] * rx + f[4] * ry + f[12], f[1] * rx + f[5] * ry + f[13], f[2] * rx + f[6] * ry + f[14], ghost?.brake ? 0.9 * a * bright : 0, 1.1 * bright, 0.04 * bright, 0.03 * bright)
    glow.commit()
  }

  /** GPU objects still alive, for leak checks. */
  get memory() {
    return this.renderer.info.memory
  }

  get pose() {
    return this.cam.pose
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    const el = this.renderer.domElement
    el.removeEventListener('webglcontextlost', this.lost)
    this.car.dispose()
    this.ghost.dispose()
    if (this.finer) disposeTree(this.finer)
    this.road.dispose()
    this.paint.dispose()
    this.signs.dispose()
    disposeTree(this.scene)
    this.env.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    el.remove()
  }
}

/** Glide to where it is going, and get there. */
function settle(x: number, to: number, dt: number): number {
  const y = damp(x, to, 0.15, dt)
  return Math.abs(y - to) < 0.01 ? to : y
}

/** Paint, kept off pure black and pure white so the shape still shows. As the replay does it, a little lighter. */
function bodyColour(hex: string): THREE.Color {
  const c = new THREE.Color(hex)
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl, THREE.SRGBColorSpace)
  return c.setHSL(hsl.h, Math.min(1, hsl.s * 1.05), clamp(hsl.l, 0.32, 0.78), THREE.SRGBColorSpace)
}
