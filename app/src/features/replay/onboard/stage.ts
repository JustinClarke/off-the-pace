// Owns the WebGL scene for one race: builds it, moves it to the clock's time, and draws only when something changed.
import * as THREE from 'three'
import { startOf } from '../core/start'
import type { ReplayClock, ReplayEngine, TrackStatus } from '../core/types'
import { CameraDirector, newPose, rigPose, type RigView } from './camera'
import { Fleet, REAR_LIGHT, disposeTree, loadModel, type CarLook } from './cars'
import { Ghost } from './ghost'
import { Labels } from './labels'
import { clamp, damp, fitFov, mod, smoothstep } from './math'
import { Field, newCarState, place, type CarState } from './motion'
import { RivalTag } from './rivalTag'
import { Road, type SharedUniforms } from './road'
import {
  Boards, Glow, MAST_H, Rain, buildBarriers, buildGantry, buildGarages, buildGridBoxes, buildMasts, buildSky, buildStand, buildTerrain,
  cornerAnchors, mastSpots, type Gantry,
} from './scenery'
import { buildTrack, newPathPoint, type TrackModel } from './track'
import type { Versus } from './versus'

/** The browser cannot draw 3D. The page should fall back to the track map. */
export class WebGLUnavailableError extends Error {
  readonly kind = 'webgl-unavailable'
  constructor(cause?: unknown) {
    super(`This browser cannot show the 3D view${cause instanceof Error ? `: ${cause.message}` : ''}`)
    this.name = 'WebGLUnavailableError'
  }
}

/** The browser took the 3D view away, for example when the graphics chip was reset. */
export class WebGLLostError extends Error {
  readonly kind = 'webgl-lost'
}

const STATUS_COLOUR: Record<TrackStatus, [number, number, number]> = {
  green: [0.15, 0.17, 0.19],
  yellow: [1, 0.55, 0.02],
  vsc: [1, 0.55, 0.02],
  sc: [1, 0.55, 0.02],
  red: [1, 0.05, 0.07],
}
const TYRE_COLOUR: Record<string, string> = {
  SOFT: '#ff3b3b', SUPERSOFT: '#ff3b3b', ULTRASOFT: '#b55cff', HYPERSOFT: '#ff8fc0', MEDIUM: '#ffd23f', HARD: '#f1f1ec',
  INTERMEDIATE: '#43b02a', WET: '#1e8fff',
}
const LAMPS = 5
const NO_TYRE = '#33383d'
const FOG: Record<RigView, number> = { onboard: 0.00125, chase: 0.00125, heli: 0.0009 }

export interface FrameStats { frames: number; cpuMs: number; dpr: number; calls: number; triangles: number }

export interface StageOptions {
  /** A driver, or in a duel the key of the viewer's car. */
  driver: string
  view: RigView
  calm: boolean
  onPick: (code: string) => void
  /** Two laps and nothing else on the road. */
  versus?: Versus
}

export class Stage {
  readonly stats: FrameStats = { frames: 0, cpuMs: 0, dpr: 1, calls: 0, triangles: 0 }
  /** Set by the owner; called when the followed car has no data here, and again when it does. */
  onMissing: (missing: boolean) => void = () => undefined

  readonly track: TrackModel
  readonly field: Field
  readonly road: Road
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.22, 5000)
  private readonly fleet: Fleet
  private readonly looks: CarLook[]
  private readonly glow: Glow
  private readonly boards: Boards
  private readonly gantry: Gantry
  private readonly labels: Labels
  private readonly anchors: ReturnType<typeof cornerAnchors>
  private readonly masts: number
  private readonly rain = new Rain()
  private readonly sky: THREE.Mesh
  private readonly env: THREE.WebGLRenderTarget
  private readonly director = new CameraDirector()
  private readonly target = newPose()
  private readonly shared: SharedUniforms
  private readonly rings: THREE.Color[]
  private readonly gaps: string[]
  private readonly ranks: number[]
  private readonly hex: string[]
  private readonly ghost: CarState = newCarState('', 0)
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ')
  private readonly statusTarget = new THREE.Color(...STATUS_COLOUR.green)
  private readonly accentTarget = new THREE.Color()
  private readonly lead: number[] = []
  private readonly lamps: boolean
  private readonly halo = new THREE.Color()
  private readonly vs: Versus | null
  private readonly rival: { ghost: Ghost; tag: RivalTag } | null = null
  /** Where the words for each braking band stand. */
  private readonly signs: { s: number; x: number; y: number; z: number; text: string; detail: string; tone: string; w: number }[] = []

  private driver = ''
  private view: RigView = 'onboard'
  private calm = false
  private lastT = NaN
  private lastWall = 0
  private dirty = true
  private settle = 0
  private missing = false
  private wet = 0
  private slowT = -Infinity
  private w = 1
  private h = 1
  private dpr = 1
  private slowFrames = 0
  private runFrames = 0
  private disposed = false
  private readonly off: () => void

  constructor(
    host: HTMLElement,
    labelHost: HTMLElement,
    private readonly engine: ReplayEngine,
    private readonly clock: ReplayClock,
    opts: StageOptions,
  ) {
    const canvas = document.createElement('canvas')
    canvas.className = 'rp-ob-canvas'
    canvas.setAttribute('aria-hidden', 'true')
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    } catch (e) {
      throw new WebGLUnavailableError(e)
    }
    host.append(canvas)
    const r = this.renderer
    r.toneMapping = THREE.NeutralToneMapping
    r.toneMappingExposure = 1.1
    r.info.autoReset = true

    const race = engine.race
    this.driver = opts.driver
    this.view = opts.view
    this.calm = opts.calm
    const vs = (this.vs = opts.versus ?? null)
    this.lamps = !vs && startOf(race).kind === 'lights'
    this.track = buildTrack(race.track)
    const track = this.track
    this.shared = {
      uAccent: { value: new THREE.Color() },
      uFog: { value: new THREE.Color(0x0e151d) },
      uFogK: { value: FOG[opts.view] },
      uStatus: { value: this.statusTarget.clone() },
    }

    this.field = new Field(engine, track, () => (this.dirty = true), vs?.timeOf, vs?.cars)
    const seenTeams = new Set<string>()
    this.hex = []
    this.looks = this.field.cars.map((c, i) => {
      const d = race.drivers.find((q) => q.code === c.driver)
      const hex = vs?.cars[i].color ?? d?.color ?? '#8a97a3'
      this.hex.push(hex)
      const second = d ? seenTeams.has(d.teamId || d.team) : false
      if (d) seenTeams.add(d.teamId || d.team)
      return { code: vs?.cars[i].label ?? c.code, number: d?.number ?? 0, colour: bodyColour(hex), helmet: new THREE.Color(second ? 0xf2c11d : 0xf2f5f7) }
    })
    this.rings = this.field.cars.map((_, i) => new THREE.Color(vs?.cars[i].tyre ?? NO_TYRE))
    this.gaps = this.field.cars.map(() => '')
    this.ranks = this.field.cars.map(() => 99)

    const pm = new THREE.PMREMGenerator(r)
    const studio = lightRig()
    this.env = pm.fromScene(studio, 0.03)
    disposeTree(studio)
    pm.dispose()
    this.scene.environment = this.env.texture
    this.scene.environmentIntensity = 0.55
    const key = new THREE.DirectionalLight(0xdfe9ff, 0.9)
    key.position.set(-0.5, 1, 0.35)
    this.scene.add(key)

    this.sky = buildSky(this.shared)
    this.road = new Road(track, this.shared)
    this.boards = new Boards(track, race.track, this.shared)
    const spots = mastSpots(track)
    this.masts = spots.length
    this.scene.add(this.sky, buildTerrain(track, this.shared), this.road.group, buildBarriers(track, this.shared), this.boards.mesh)
    this.scene.add(buildMasts(spots))
    const garages = buildGarages(track, this.shared)
    if (garages) this.scene.add(garages)

    // The grid is drawn from where the whole field stood, whoever is shown.
    const start = vs ? new Field(engine, track) : this.field
    start.update(Math.max(race.tStart, -1), 0, 0, vs ? '' : opts.driver)
    const onGrid = start.cars.filter((c) => c.active && c.pit < 0.5 && Math.abs(c.dist) < 700)
    if (onGrid.length) this.scene.add(buildGridBoxes(track, onGrid))
    const front = onGrid.reduce((s, c) => Math.max(s, c.dist), -Infinity)
    this.gantry = buildGantry(track, Number.isFinite(front) ? front + 24 : 14)
    this.scene.add(this.gantry.group)
    const stand = buildStand(track, this.shared, Number.isFinite(front) ? front - 40 : 20)
    if (stand) this.scene.add(stand)
    this.field.reset()

    this.fleet = new Fleet(this.looks)
    this.scene.add(this.fleet.group)
    this.glow = new Glow(LAMPS + this.masts + this.field.cars.length * 2 + (vs ? 1 : 0), this.shared)
    spots.forEach((p, i) => this.glow.set(LAMPS + i, p.x, p.y + MAST_H, p.z, 5.2, 0.42, 0.47, 0.54))
    this.scene.add(this.glow.points, this.rain.lines)

    this.anchors = cornerAnchors(track, race.track)
    this.labels = new Labels(labelHost, 5, 9, opts.onPick, vs ? 5 : 0)
    if (vs) this.rival = this.stageRival(vs, labelHost)
    this.setAccent(true)

    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.addEventListener('webglcontextlost', this.onLost)
    void this.loadCars()
    void document.fonts?.load('800 92px "Saira Condensed"').then(() => {
      if (this.disposed) return
      this.boards.redraw()
      this.fleet.refreshMarkings()
      this.dirty = true
    }, () => undefined)
    this.off = clock.onFrame(this.frame)
  }

  private stageRival(vs: Versus, labelHost: HTMLElement) {
    const { track } = this
    const [mine, rival] = vs.cars
    const o = { r: 0, g: 0, b: 0, a: 0, rival: false }
    this.road.paint((frac, p, m) => {
      const s = frac * track.length
      vs.paint(s, o)
      p.r = o.r / 255
      p.g = o.g / 255
      p.b = o.b / 255
      p.a = o.a
      m.rungs = o.rival ? 1 : 0
      m.mine = m.rival = m.both = 0
      for (const b of vs.bands) {
        const k = 1 - smoothstep(0.55, 1, Math.abs(s - (b.fromM + b.toM) / 2) / ((b.toM - b.fromM) / 2))
        if (b.side === null) m.both = Math.max(m.both, k)
        else if (b.side) m.rival = Math.max(m.rival, k)
        else m.mine = Math.max(m.mine, k)
      }
    }, mine.color, rival.color)
    const at = newPathPoint()
    for (const b of vs.bands) {
      const s = (b.fromM + b.toM) / 2
      const both = b.side === null
      place(track, s, b.side === null ? 0 : b.side ? 4.6 : -4.6, 0, 0, at)
      const label = b.side === null ? '' : vs.cars[b.side].label
      this.signs.push({ s, x: at.x, y: at.y + 0.5, z: at.z, text: both ? 'Both brake' : label, detail: both ? 'too close to call' : 'brakes', tone: both ? '#d8dfe6' : vs.cars[b.side!].color, w: both ? 200 : 100 })
    }
    this.halo.set(rival.color)
    const ghost = new Ghost(rival.color, this.shared)
    this.scene.add(ghost.group)
    return { ghost, tag: new RivalTag(labelHost, rival.label, rival.color, vs.clear) }
  }

  /** Something the clock does not know about has changed, such as where the two cars are set level. */
  refresh() {
    this.lastT = NaN
    this.dirty = true
  }

  onGone: () => void = () => undefined
  // Everything on the card is gone with it, so the view is rebuilt from nothing if it is wanted again.
  private readonly onLost = () => this.onGone()

  /** Far cars first (small file), then the driven car and its neighbours. Any failure leaves what is already on screen. */
  private async loadCars() {
    try {
      const far = await loadModel('far')
      if (this.disposed) return disposeTree(far)
      this.rival?.ghost.setModel(far)
      this.fleet.setFar(far)
      this.dirty = true
      const mobile = await loadModel('mobile')
      if (this.disposed) return disposeTree(mobile)
      this.fleet.setHero(mobile)
      if (this.rival) this.rival.ghost.setModel(mobile)
      else this.fleet.setNear(mobile)
      this.dirty = true
      // The finest model is only worth its weight on a big screen, where the driver's own cockpit fills a third of it.
      if (this.w < 900 || window.matchMedia('(pointer: coarse)').matches) return
      const high = await loadModel('high')
      if (this.disposed) return disposeTree(high)
      this.fleet.setHero(high)
      this.dirty = true
    } catch (e) {
      if (!this.disposed) console.warn('3D car model did not load', e)
    }
  }

  setDriver(code: string) {
    if (code === this.driver) return
    this.driver = code
    this.setAccent(this.calm)
    this.beginMove()
  }

  setView(v: RigView) {
    if (v === this.view) return
    this.view = v
    this.beginMove()
  }

  setCalm(calm: boolean) {
    this.calm = calm
    this.dirty = true
  }

  resize(w: number, h: number) {
    if (w < 2 || h < 2) return
    this.w = w
    this.h = h
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.glow.uniforms.uHalfH.value = (h * this.dpr) / 2
    this.dirty = true
  }

  /** The car nearest a click, if there is one. */
  pick(px: number, py: number): string | null {
    let best = 46
    let code: string | null = null
    const v = new THREE.Vector3()
    for (const c of this.field.cars) {
      if (!c.active || c.code === this.driver) continue
      v.set(c.x, c.y + 0.5, c.z).project(this.camera)
      if (v.z > 1) continue
      const d = Math.hypot((v.x * 0.5 + 0.5) * this.w - px, (0.5 - v.y * 0.5) * this.h - py)
      if (d < best) {
        best = d
        code = c.code
      }
    }
    return code
  }

  private setAccent(now: boolean) {
    const i = this.field.get(this.driver)?.index
    // In a duel, colour on the ground means one thing only: who gains there.
    this.accentTarget.set(i === undefined || this.vs ? '#c9d3dc' : this.hex[i])
    // Dark team colours still have to light a road.
    const l = Math.max(this.accentTarget.r, this.accentTarget.g, this.accentTarget.b)
    if (l < 0.75) this.accentTarget.multiplyScalar(0.75 / Math.max(l, 0.05))
    if (now) this.shared.uAccent.value.copy(this.accentTarget)
    this.settle = 1
  }

  private subject(t: number): CarState {
    const c = this.field.get(this.driver)
    const gone = !c?.active
    if (gone !== this.missing) {
      this.missing = gone
      this.onMissing(gone)
    }
    if (c && !gone) return c
    // Nothing to follow: wait where the car was last seen, or where it will first appear.
    const g = this.ghost
    if (g.code !== this.driver || !g.active || Math.abs(t - g.a) > 1e9) {
      g.code = this.driver
      g.active = true
      g.dist = this.lastSeen(t)
    }
    const m = this.track
    const i = Math.floor(mod(g.dist, m.length) / m.step) % m.n
    g.x = m.x[i]
    g.y = m.y[i]
    g.z = m.z[i]
    g.yaw = m.yaw[i]
    g.slope = m.slope[i]
    g.v = g.a = g.aLat = 0
    return g
  }

  private lastSeen(t: number): number {
    const { tStart, tEnd } = this.engine.race
    for (let q = t; q >= tStart; q -= 1) {
      const p = this.engine.pos(this.driver, q)
      if (p) return p.progress * this.track.length
    }
    for (let q = t; q <= tEnd; q += 5) {
      const p = this.engine.pos(this.driver, q)
      if (p) return p.progress * this.track.length
    }
    return 0
  }

  private beginMove() {
    this.ghost.active = false
    this.field.update(this.clock.now(), 0, 0, this.driver)
    const c = this.subject(this.clock.now())
    rigPose(this.track, c, this.effectiveView(), this.fast(), this.calm, this.target)
    this.director.move(this.target, c, this.calm)
    this.settle = 1
    this.dirty = true
  }

  private effectiveView(): RigView {
    return this.missing ? 'heli' : this.view
  }

  private fast() {
    return smoothstep(2.5, 20, this.clock.speed())
  }

  private readonly frame = (t: number) => {
    if (this.disposed) return
    const wall = performance.now()
    const real = this.lastWall ? (wall - this.lastWall) / 1000 : 0
    this.lastWall = wall
    const moved = t !== this.lastT
    if (!moved && !this.dirty && !this.director.moving && this.settle <= 0) {
      this.runFrames = 0
      return
    }
    const speed = this.clock.speed()
    const dt = Number.isNaN(this.lastT) ? 0 : t - this.lastT
    // More than the clock could have moved by itself: someone scrubbed.
    const expected = this.clock.playing() ? real * speed : 0
    const jump = Number.isNaN(this.lastT) || Math.abs(dt - expected) > 0.7 + 0.25 * speed
    this.lastT = t
    this.dirty = false
    if (jump) {
      this.field.reset()
      this.director.cut()
      this.ghost.active = false
      this.slowT = -Infinity
    }
    this.watchPace(real, moved)
    this.draw(t, jump ? 0 : dt, Math.min(real, 0.1))
    this.stats.cpuMs = performance.now() - wall
    this.stats.frames++
  }

  /** Drop resolution a step when frames keep running long while playing. */
  private watchPace(real: number, moved: boolean) {
    if (!moved || real > 0.25) return
    this.runFrames++
    if (this.runFrames < 30) return
    this.slowFrames = damp(this.slowFrames, real > 0.0215 ? 1 : 0, 0.8, real)
    if (this.slowFrames > 0.7 && this.dpr > 1) {
      this.dpr = Math.max(1, this.dpr - 0.34)
      this.slowFrames = 0
      this.runFrames = 0
      this.resize(this.w, this.h)
    }
  }

  private slowUpdate(clockT: number) {
    const { vs } = this
    const t = vs ? vs.timeOf(this.driver, clockT) : clockT
    const s = STATUS_COLOUR[vs ? 'green' : this.engine.statusAt(t)]
    this.statusTarget.setRGB(s[0], s[1], s[2])
    let wet = false
    for (const w of this.engine.race.weather) {
      if (w.t > t) break
      wet = w.rain
    }
    this.wet = wet ? 1 : 0
    if (vs) return
    for (const row of this.engine.order(t)) {
      const c = this.field.get(row.code)
      if (!c) continue
      this.ranks[c.index] = row.pos
      const ring = row.compound ? TYRE_COLOUR[row.compound] : undefined
      this.rings[c.index].set(ring ?? NO_TYRE)
      this.gaps[c.index] = row.gapAhead === null ? '' : row.gapAhead.toFixed(1)
    }
  }

  private draw(t: number, dt: number, real: number) {
    const { camera, shared, field, fleet } = this
    field.update(t, dt, real, this.driver)
    const c = this.subject(t)
    if (Math.abs(t - this.slowT) > 0.25 * Math.max(1, this.clock.speed() / 4) || t < this.slowT) {
      this.slowT = t
      this.slowUpdate(t)
    }

    const view = this.effectiveView()
    const fast = this.fast()
    rigPose(this.track, c, view, fast, this.calm, this.target)
    const p = this.director.update(this.target, c, real)
    camera.position.set(p.x, p.y, p.z)
    // Camera looks down -Z, so its heading is the track heading turned half way round.
    this.euler.set(p.pitch, p.yaw + Math.PI, p.roll)
    camera.quaternion.setFromEuler(this.euler)
    const fov = fitFov(p.fov, camera.aspect, view === 'heli' ? 40 : 52)
    if (Math.abs(camera.fov - fov) > 1e-3 || this.settle === 1) {
      camera.fov = fov
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    this.sky.position.copy(camera.position)

    // Colours ease to a new driver or status.
    this.settle = Math.max(0, this.settle - real / 0.9)
    const e = this.settle > 0 && !this.calm ? 1 - Math.exp(-real / 0.14) : 1
    shared.uAccent.value.lerp(this.accentTarget, e)
    const st = shared.uStatus.value
    st.lerp(this.statusTarget, clamp(real / 0.25 + (dt === 0 ? 1 : 0), 0, 1))
    shared.uFogK.value = damp(shared.uFogK.value, FOG[view], this.director.moving ? 0.15 : 0, real)
    this.road.uniforms.uCar.value.set(mod(c.dist, this.track.length), c.lat)
    this.road.uniforms.uGlow.value = this.missing || this.vs ? 0 : (1 - c.pit) * (view === 'heli' ? 1.5 : 1)

    const wetness = this.road.uniforms.uWet
    wetness.value = dt === 0 ? this.wet : damp(wetness.value, this.wet, 1.2, real)
    const rain = this.rain.uniforms
    this.rain.lines.visible = wetness.value > 0.02 && !this.calm
    rain.uAmount.value = wetness.value * (1 - 0.5 * fast)
    rain.uFall.value = (rain.uFall.value + real * 11) % 18
    // Streaks lean back along the car's own movement, as they would on a camera.
    const lean = Math.min(c.v * 0.014, 1.1)
    rain.uMove.value.set(Math.sin(c.yaw) * lean, 0, Math.cos(c.yaw) * lean)

    fleet.update(field.cars, this.rings, field.get(this.driver)?.index ?? -1, camera.position, this.calm, this.w < 520 ? 18 : 42, this.vs ? 1 : -1)
    this.lights(t)
    if (this.vs && this.rival) this.drawRival(this.vs, this.rival, t, c, view, real, dt)
    else this.drawLabels(c, view)

    this.renderer.render(this.scene, camera)
    this.stats.dpr = this.dpr
    this.stats.calls = this.renderer.info.render.calls
    this.stats.triangles = this.renderer.info.render.triangles
  }

  private lights(t: number) {
    const { glow, field, fleet, camera } = this
    // Five red lamps, all on until lights out: the time of lights out is the only part the data gives.
    this.gantry.lamps.forEach((l, i) => {
      const on = this.lamps && t < 0 && t > -6 + i
      glow.set(i, l.x, l.y, l.z, on ? 2.2 : 0, 1.6, 0.05, 0.03)
    })
    let k = LAMPS + this.masts
    for (const c of field.cars) {
      const e = fleet.frames[c.index].elements
      const x = e[0] * REAR_LIGHT[0] + e[4] * REAR_LIGHT[1] + e[12]
      const y = e[1] * REAR_LIGHT[0] + e[5] * REAR_LIGHT[1] + e[13]
      const z = e[2] * REAR_LIGHT[0] + e[6] * REAR_LIGHT[1] + e[14]
      const behind = (camera.position.x - x) * e[0] + (camera.position.y - y) * e[1] + (camera.position.z - z) * e[2] < 0
      const on = c.active && behind
      const b = c.brake ? 1 : 0.13
      glow.set(k++, x, y, z, on ? (c.brake ? 0.95 : 0.55) : 0, 1.5 * b, 0.05 * b, 0.035 * b)
      // A pale lamp ahead of oncoming or distant cars would be a lie; leave the second slot for the brake bar on the wing.
      const wx = x + e[4] * 0.52
      const wy = y + e[5] * 0.52
      const wz = z + e[6] * 0.52
      glow.set(k++, wx, wy, wz, on && c.brake ? 0.42 : 0, 0.9, 0.03, 0.02)
    }
    if (this.vs) {
      // A halo that grows as the car shrinks, so the rival can be found a long way off.
      const o = field.cars[1]
      const far = smoothstep(40, 260, Math.hypot(o.x - camera.position.x, o.z - camera.position.z))
      glow.set(k, o.x, o.y + 0.7, o.z, o.active ? far * 9 : 0, this.halo.r * 0.8, this.halo.g * 0.8, this.halo.b * 0.8)
    }
    glow.commit()
  }

  /** The rival, the gap to it, and the words on the road ahead. */
  private drawRival(vs: Versus, rival: { ghost: Ghost; tag: RivalTag }, t: number, c: CarState, view: RigView, real: number, dt: number) {
    const { labels, camera, field, track } = this
    const o = field.cars[1]
    rival.ghost.pose(this.fleet.frames[1], o.active)
    this.road.uniforms.uLevel.value = vs.levelM() ?? -1
    labels.begin(camera, this.w, this.h)
    const small = this.w < 520
    rival.tag.update(camera, c, o, vs.gapAt(t), this.w, this.h, dt === 0 ? 0 : real)
    labels.claim(this.w - vs.clear.w / 2, vs.clear.h / 2, vs.clear.w, vs.clear.h)
    labels.claim(rival.tag.x, rival.tag.y - 15, rival.tag.w + 8, 34)
    if (view === 'heli') labels.note(c.x, c.y + 2.2, c.z, vs.cars[0].label, '', vs.cars[0].color, 50, 1)
    for (const b of this.signs) {
      const ahead = mod(b.s - c.dist + 40, track.length) - 40
      if (ahead > 320) continue
      labels.note(b.x, b.y, b.z, b.text, b.detail, b.tone, b.w, (1 - smoothstep(220, 320, ahead)) * smoothstep(-40, -10, ahead))
    }
    if (!small) {
      for (const a of this.anchors) {
        const ahead = mod(a.s - c.dist + 140, track.length)
        if (ahead < 760) labels.corner(a.x, a.y, a.z, a.text, 1 - smoothstep(560, 760, ahead))
      }
    }
    labels.end()
  }

  private drawLabels(c: CarState, view: RigView) {
    const { labels, field, camera, track } = this
    const small = this.w < 520
    const heli = view === 'heli'
    labels.begin(camera, this.w, this.h)
    const mine = field.get(this.driver)
    const rank = mine ? this.ranks[mine.index] : 99
    if (heli && mine?.active) labels.car(mine.x, mine.y + 2.2, mine.z, mine.code, '', this.hex[mine.index], 1)

    // Nearest first, so the ones that matter claim their space.
    const lead = this.lead
    lead.length = 0
    const range = heli ? 170 : 210
    for (const o of field.cars) {
      if (!o.active || o === mine) continue
      const d = Math.hypot(o.x - camera.position.x, o.z - camera.position.z)
      // In front of the camera: cars behind it must not use up the places.
      const front = (o.x - camera.position.x) * Math.sin(this.director.pose.yaw) + (o.z - camera.position.z) * Math.cos(this.director.pose.yaw)
      if (d < range && front > 3) lead.push(o.index)
    }
    lead.sort((a, b) => this.weight(a, rank, c) - this.weight(b, rank, c))
    const max = small ? 1 : heli ? 4 : 3
    for (let i = 0, shown = 0; i < lead.length && shown < max; i++) {
      const o = field.cars[lead[i]]
      const d = Math.sqrt(this.dist2(lead[i]))
      const next = this.ranks[o.index] === rank - 1
      const prev = this.ranks[o.index] === rank + 1
      const gap = small ? '' : next && mine ? this.gaps[mine.index] : prev ? this.gaps[o.index] : ''
      const fade = (next || prev ? 1 : 0.72) * (1 - smoothstep(range * 0.75, range, d))
      if (labels.car(o.x, o.y + 1.22 + d * 0.016, o.z, o.code, gap && (gap === '0.0' ? 'level' : `${next ? '↑' : '↓'} ${gap} s`), this.hex[o.index], fade)) shown++
    }

    if (heli && !small) {
      for (const a of this.anchors) {
        const ahead = mod(a.s - c.dist + 140, track.length)
        const d = Math.hypot(a.x - c.x, a.z - c.z)
        if (d < 620) labels.corner(a.x, a.y, a.z, a.text, (ahead < 900 ? 1 : 0.6) * (1 - smoothstep(420, 620, d)))
      }
    }
    labels.end()
  }

  /** Label order: the cars either side in the race first, then whoever is closest to the driver. */
  private weight(i: number, rank: number, c: CarState) {
    const o = this.field.cars[i]
    return (Math.abs(this.ranks[i] - rank) === 1 ? 0 : 1e6) + (o.x - c.x) ** 2 + (o.z - c.z) ** 2
  }

  private dist2(i: number) {
    const o = this.field.cars[i]
    const p = this.camera.position
    return (o.x - p.x) ** 2 + (o.y - p.y) ** 2 + (o.z - p.z) ** 2
  }

  /** Camera pose of the last frame, for tests and tooling. */
  get cameraPose() {
    return this.director.pose
  }

  /** GPU objects still alive, for leak checks. */
  get memory() {
    return this.renderer.info.memory
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.off()
    this.labels.dispose()
    this.rival?.tag.dispose()
    this.fleet.dispose()
    this.road.dispose()
    this.boards.dispose()
    disposeTree(this.scene)
    this.env.dispose()
    const el = this.renderer.domElement
    el.removeEventListener('webglcontextlost', this.onLost)
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    el.remove()
  }
}

/** Paint, in the scene's linear space, kept off pure black and pure white so shape still shows. */
function bodyColour(hex: string): THREE.Color {
  const c = new THREE.Color(hex)
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl, THREE.SRGBColorSpace)
  return c.setHSL(hsl.h, Math.min(1, hsl.s * 1.05), clamp(hsl.l, 0.2, 0.78), THREE.SRGBColorSpace)
}

/** What the paint reflects: long strip lights in a dark room. */
function lightRig(): THREE.Scene {
  const s = new THREE.Scene()
  s.background = new THREE.Color(0x0b1016)
  const strip = (w: number, h: number, x: number, y: number, z: number, power: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power * 1.04, power * 1.12), side: THREE.DoubleSide }))
    m.position.set(x, y, z)
    m.lookAt(0, 0, 0)
    s.add(m)
  }
  strip(3, 14, -5, 7, 0, 9)
  strip(3, 14, 5, 7, 0, 9)
  strip(16, 1.2, 0, 3, -9, 4)
  strip(16, 1.2, 0, 3, 9, 4)
  strip(1, 16, -10, 2, 0, 2.5)
  strip(1, 16, 10, 2, 0, 2.5)
  return s
}
