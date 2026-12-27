// The car: a rigid body on the road surface, four tyres, eight gears. No three.js, no allocation in step().
// Inside this file the car's own axes are x forward, y LEFT, and turning left is positive; CarSim is "+ = right" for
// steer input, vLat, ay and lat, so signs flip only where Controls come in and where CarSim is written.
import { clamp, mod, smoothstep } from '../../replay/onboard/math'
import { newPathPoint, samplePath, type TrackModel } from '../../replay/onboard/track'
import { STEP, type Assists, type CarPhysics, type CarSim, type Controls, type Surface } from '../core/types'
import { helpLine, helpSpeeds, type HelpSpeeds } from './help'
import type { CarSpec } from './spec'

const G = 9.81
const FL = 0
const RL = 2
const TAU = Math.PI * 2

/** A number from outside, made safe. */
const safe = (x: number, lo: number, hi: number) => (x > lo ? (x < hi ? x : hi) : x <= lo ? lo : 0)

export class Car implements CarPhysics {
  readonly car: CarSim = {
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, v: 0, vLat: 0, yawRate: 0, ax: 0, ay: 0, steer: 0, spin: 0,
    gear: 1, rpm: 0, throttle: 0, brake: 0, drsOpen: 0, drsAllowed: false, s: 0, lat: 0, slipFront: 0, slipRear: 0,
    wheels: ['road', 'road', 'road', 'road'], hit: 0,
  }

  private readonly path = newPathPoint()
  /** Wheel positions from the centre of mass: forward, left. */
  private readonly px: Float64Array
  private readonly py: Float64Array
  /** Per wheel: rotation speed rad/s, load N, grip factor and extra drag of the ground under it. */
  private readonly omega = new Float64Array(4)
  private readonly load = new Float64Array(4)
  private readonly ground = new Float64Array(4)
  private readonly slow = new Float64Array(4)
  /** Mutable numbers kept in a typed array, so writing them never makes garbage. */
  private readonly st = new Float64Array(24)
  /** Tyre curve constants. */
  private readonly curveB: number
  private readonly tanF: number
  private readonly tanR: number

  private assists: Assists
  private reverse = false
  private drsLatch = false
  /** Brake help's speeds, there only while it is on. */
  private help: HelpSpeeds | null = null
  /** Steering help's line, metres right of the centreline per sample, there only while it is on. */
  private lean: Float64Array | null = null

  constructor(
    private readonly m: TrackModel,
    private readonly zones: { startS: number; endS: number }[],
    assists: Assists,
    private readonly p: CarSpec,
  ) {
    const h = p.trackWidth / 2
    this.px = Float64Array.of(p.toFront, p.toFront, -p.toRear, -p.toRear)
    this.py = Float64Array.of(h, -h, h, -h)
    this.curveB = Math.tan(Math.PI / 2 / p.shape)
    this.tanF = Math.tan(p.peakFront)
    this.tanR = Math.tan(p.peakRear)
    this.assists = { ...assists }
    this.setAssists(assists)
    this.reset(0, 0, 0)
  }

  setAssists(a: Assists) {
    this.assists = { ...a }
    this.help = a.brakeHelp ? helpSpeeds(this.m, this.p) : null
    this.lean = a.steerHelp ? helpLine(this.m, this.p) : null
    this.st[HELP] = this.st[LEAN] = this.st[AWAY] = 0
    this.st[OWN] = this.p.help.fresh
  }

  reset(s: number, lat: number, v: number) {
    const { car, m, st, p, path } = this
    const at = !Number.isFinite(s) ? 0 : s >= 0 && s < m.length ? s : mod(s, m.length)
    samplePath(m, at, path)
    const room = p.halfWidth + 0.05
    car.s = at
    car.lat = clamp(Number.isFinite(lat) ? lat : 0, -this.wallAt(m.vergeL, at) + room, this.wallAt(m.vergeR, at) - room)
    car.yaw = path.yaw
    car.x = path.x - Math.cos(path.yaw) * car.lat
    car.z = path.z + Math.sin(path.yaw) * car.lat
    const speed = Number.isFinite(v) ? clamp(v, 0, 110) : 0
    car.v = speed
    car.vLat = car.yawRate = car.ax = car.ay = car.steer = car.spin = 0
    car.throttle = car.brake = car.drsOpen = car.slipFront = car.slipRear = car.hit = 0
    st.fill(0)
    st[OWN] = p.help.fresh
    st[VX] = Math.sin(path.yaw) * speed
    st[VZ] = Math.cos(path.yaw) * speed
    this.omega.fill(speed / p.wheelRadius)
    this.reverse = false
    this.drsLatch = false
    let g = 1
    while (g < 8 && speed * p.gears[g - 1] > p.shiftUpAt * 0.97) g++
    car.gear = g
    car.rpm = Math.max(p.idle, speed * p.gears[g - 1])
    car.drsAllowed = this.inZone(at)
    this.surfaces()
    this.pose()
  }

  step(c: Controls) {
    const { car, p, st, path, omega, load, px, py } = this
    const dt = STEP
    const steerIn = safe(c.steer, -1, 1)
    let throttle = safe(c.throttle, 0, 1)
    let brake = safe(c.brake, 0, 1)

    // --- Where the car is going, in its own axes.
    const sin = Math.sin(car.yaw)
    const cos = Math.cos(car.yaw)
    const u = st[VX] * sin + st[VZ] * cos
    const w = st[VX] * cos - st[VZ] * sin
    const r = car.yawRate
    const speed = Math.sqrt(u * u + w * w)

    // --- Reverse: hold the brake at standstill. Pedals swap jobs until the throttle is pressed again.
    if (this.reverse) {
      if ((throttle > 0.1 && u > -0.5) || (c.shiftUp && u > -1)) {
        this.reverse = false
        car.gear = 1
        st[HOLD] = 0
      } else {
        const t = throttle
        throttle = brake
        brake = t
      }
    } else if (speed < 0.5 && brake > 0.4 && throttle < 0.1) {
      st[HOLD] += dt
      if (st[HOLD] > p.reverseDelay) {
        this.reverse = true
        car.gear = -1
        throttle = brake
        brake = 0
      }
    } else st[HOLD] = 0

    // --- Brake help. The player's own foot always counts: the harder of the two brakes wins.
    const foot = brake
    if (this.help) {
      st[THROTTLE] = throttle
      st[BRAKE] = brake
      this.slowDown()
      throttle = Math.min(throttle, st[CAP])
      brake = Math.max(brake, st[HELP])
    }

    // --- DRS: inside a zone, off the brakes. Braking shuts it until the button is let go.
    car.drsAllowed = this.inZone(car.s)
    if (!c.drs) this.drsLatch = false
    else if (foot > 0.05) this.drsLatch = true
    const flap = c.drs && car.drsAllowed && !this.drsLatch && !this.reverse && brake <= 0.05 ? 1 : 0
    car.drsOpen = flap ? Math.min(1, car.drsOpen + dt / p.drsOpenS) : Math.max(0, car.drsOpen - dt / p.drsCloseS)

    // --- Air. A car going sideways loses most of its downforce.
    const face = speed > 1 ? Math.max(0.35, (u * u) / (speed * speed)) : 1
    const q = 0.5 * p.rho * speed * speed
    const down = q * p.downArea * face * (u > 0 ? 1 : 0.4) * (1 - p.drsDown * car.drsOpen)
    const drag = q * p.dragArea * (1 - p.drsDrag * car.drsOpen) * (2 - face)

    // --- Load on each wheel, from the accelerations a moment ago (the springs' lag, and no algebraic loop).
    const base = p.toFront + p.toRear
    const weight = p.mass * G
    const pitchN = (p.mass * st[AXF] * p.comHeight) / base
    const front = Math.max(200, (weight * p.toRear) / base + down * p.downFront - pitchN)
    const rear = Math.max(200, (weight * p.toFront) / base + down * (1 - p.downFront) + pitchN)
    const rollN = (p.mass * st[AYF] * p.comHeight) / p.trackWidth
    // Accelerating left throws load on to the right wheels.
    const rf = clamp(rollN * p.rollFront, -front * 0.48, front * 0.48)
    const rr = clamp(rollN * (1 - p.rollFront), -rear * 0.48, rear * 0.48)
    load[0] = front / 2 - rf
    load[1] = front / 2 + rf
    load[2] = rear / 2 - rr
    load[3] = rear / 2 + rr

    // --- Shake on kerbs: a fixed buzz, faster with speed, never faster than the step can show.
    st[BUZZ] = (st[BUZZ] + Math.min(speed * 3.2, 200) * dt) % TAU
    let kerbs = 0
    for (let i = 0; i < 4; i++) {
      if (car.wheels[i] === 'road' || car.wheels[i] === 'paving') continue
      const k = car.wheels[i] === 'kerb' ? 1 : 0.6
      kerbs += k
      load[i] *= 1 + p.kerbShake * k * Math.sin(st[BUZZ] + i * 1.9) * Math.min(1, speed / 15)
    }

    // --- Steering. Controls: + = right. Wheels: + = left.
    const abs = this.assists.abs
    const calm = this.assists.stability
    const uf = Math.max(Math.abs(u), p.slipFloor)
    const goF = Math.atan((w + p.toFront * r) / uf)
    const goR = Math.atan((w - p.toRear * r) / uf)
    const slide = calm && u > 6 ? smoothstep(0.75, 1.5, Math.abs(goR) / p.peakRear) * smoothstep(6, 14, u) : 0
    let want = -steerIn * p.lock
    if (this.lean) {
      st[STEER] = want
      st[SIDE] = goR
      st[NOSE] = goF
      this.leanIn()
      want += st[LEAN]
    }
    if (calm && u > 6) {
      want += goR * p.counterSteer * slide
      const most = p.peakFront * p.steerLimit
      const soft = 1 - smoothstep(6, 14, u)
      const lim = most + soft * p.lock
      want = clamp(want, goF - lim, goF + lim)
    }
    want = clamp(want, -p.lock, p.lock)
    car.steer += clamp(want - car.steer, -p.steerRate * dt, p.steerRate * dt)
    const sd = Math.sin(car.steer)
    const cd = Math.cos(car.steer)

    // --- Engine and gears. Force at the rear tyres for this rpm and throttle.
    st[ROAD] = u > 0 ? u : 0
    st[THROTTLE] = throttle
    st[BRAKE] = brake
    this.shift(c)
    const spinV = ((omega[2] + omega[3]) / 2) * p.wheelRadius
    const g = this.reverse ? 1 : car.gear
    const ratio = p.gears[g - 1]
    const turning = Math.abs(spinV) * ratio
    car.rpm = Math.max(p.idle, Math.min(turning, p.limiter * 1.04))
    let drive = 0
    if (this.reverse) {
      drive = -throttle * p.reverseForce * clamp((p.reverseSpeed + spinV) / 2, 0, 1)
    } else if (throttle > 0) {
      // Below idle the clutch slips: the engine keeps turning and pushes with the torque it has there.
      const cut = clamp((p.limiter - turning) / 150, 0, 1) * (st[CUT] > 0 ? 0.25 : 1)
      drive = ((throttle * p.power * powerAt(car.rpm)) / (car.rpm / ratio)) * cut
    }
    if (st[CUT] > 0) st[CUT] -= dt
    const coast = this.reverse ? 0 : p.engineBrake * (1 - Math.min(1, throttle * 4)) * clamp(car.rpm / 10000, 0.3, 1.2)

    // --- Tyres.
    const R = p.wheelRadius
    const tc = this.assists.traction
    const aid = tc === 'high' ? p.tractionHigh : p.tractionLow
    const gripR0 = load[2] * this.ground[2] + load[3] * this.ground[3]
    let fx = 0
    let fy = 0
    let mz = 0
    let asked = 0
    let given = 0
    let grip = 0
    let slipF = 0
    let slipR = 0
    const soft = p.vergeCrawl + (1 - p.vergeCrawl) * smoothstep(0, p.vergeFull, speed)
    for (let i = 0; i < 4; i++) {
      const isF = i < RL
      const vx = u - r * py[i]
      const vy = w + r * px[i]
      const lon = isF ? vx * cd + vy * sd : vx
      const lat = isF ? vy * cd - vx * sd : vy
      const den = Math.max(Math.abs(lon), p.slipFloor)
      const sy = lat / den / (isF ? this.tanF : this.tanR)
      const n = load[i]
      const mu = (isF ? p.gripFront : p.gripRear) * this.ground[i] * Math.exp(-p.loadSense * Math.log(n / p.refLoad))
      const most = mu * n
      grip += most
      // Grip left for driving or braking once cornering has had its share.
      const left = Math.sqrt(Math.max(0, 1 - sy * sy))

      let push = 0
      if (!isF && drive !== 0) {
        // The differential sends drive where there is grip.
        push = (drive * n * this.ground[i]) / gripR0
        asked += Math.abs(push)
        if (tc !== 'off') {
          const cap = most * Math.max(aid.floor, aid.use * left)
          push = clamp(push, -cap, cap)
        }
        given += Math.abs(push)
      }
      let hold = brake * p.brakeForce * (isF ? p.brakeFront : 1 - p.brakeFront) * 0.5
      // The closed engine brakes the rear wheels too. ABS leaves room for it, or the two together lock them.
      const motor = isF ? 0 : coast / 2
      if (abs && speed > 2) hold = Math.min(hold, Math.max(0, most * Math.max(p.absFloor, p.absUse * left) - motor))
      hold += p.rolling * n + motor

      // Wheel speed, solved implicitly: a tyre is far too stiff for this step size otherwise.
      const inertia = isF ? p.wheelInertiaFront : p.wheelInertiaRear
      const k = (dt * R) / inertia
      const old = omega[i]
      const way = old !== 0 ? Math.sign(old) : Math.sign(lon)
      let om = old
      for (let it = 0; it < 4; it++) {
        const sx = (om * R - lon) / den / p.peakSlip
        const slip = Math.sqrt(sx * sx + sy * sy)
        const a = p.shape * Math.atan(this.curveB * slip)
        const h = slip > 1e-6 ? Math.sin(a) / slip : p.shape * this.curveB
        const dg = (p.shape * this.curveB * Math.cos(a)) / (1 + this.curveB * this.curveB * slip * slip)
        const tilt = slip > 1e-6 ? (sx * sx) / (slip * slip) : 1
        const f = most * h * sx
        const slope = Math.max(0, most * (h + tilt * (dg - h))) * (R / den / p.peakSlip)
        const err = om - old - k * (push - way * hold - f)
        const d = err / (1 + k * slope)
        om -= d
        if (Math.abs(d) < 1e-4) break
      }
      // Brakes stop a wheel, they never turn it backwards: past zero it stays locked unless engine and road together win.
      if (om * way < 0) {
        const sx = -lon / den / p.peakSlip
        const slip = Math.sqrt(sx * sx + sy * sy)
        const h = slip > 1e-6 ? Math.sin(p.shape * Math.atan(this.curveB * slip)) / slip : p.shape * this.curveB
        const net = push - most * h * sx
        om = Math.abs(net) <= hold ? 0 : (k * (net - Math.sign(net) * hold)) / (1 + (k * most * h * R) / den / p.peakSlip)
      }
      omega[i] = om = clamp(om, -120, 420)
      const sx = (om * R - lon) / den / p.peakSlip
      const slip = Math.sqrt(sx * sx + sy * sy)
      const h = slip > 1e-6 ? Math.sin(p.shape * Math.atan(this.curveB * slip)) / slip : p.shape * this.curveB
      const f = most * h * sx
      const side = -most * h * sy
      const bog = speed > 0.05 ? (this.slow[i] * soft * n) / Math.max(speed, 1) : 0

      const bx = (isF ? f * cd - side * sd : f) - bog * u
      const by = (isF ? f * sd + side * cd : side) - bog * w
      fx += bx
      fy += by
      mz += px[i] * by - py[i] * bx
      if (isF) slipF += (slip * n) / front
      else slipR += (slip * n) / rear
    }
    car.slipFront = speed > 1 || slipF > 1 ? slipF : 0
    car.slipRear = speed > 1 || slipR > 1 ? slipR : 0
    car.throttle = asked > 0 ? (throttle * given) / asked : throttle
    car.brake = brake
    st[GRIP] = grip

    // --- Stability: only takes away turning nobody asked for, and only once the rear is near its limit.
    if (slide > 0) {
      const ref = (u * car.steer) / (base + 0.0012 * u * u)
      const extra = r - ref
      if (extra * r > 0) mz -= p.inertia * p.yawDamp * slide * extra
    }
    if (calm && u > 6) {
      // A jab of the stick swings the nose faster than the tyres can bend the path. Only that excess is damped.
      const most = (p.jabRoom * st[GRIP]) / p.mass / u
      const wild = r - clamp(r, -most, most)
      mz -= p.inertia * p.jabDamp * wild * smoothstep(6, 20, u)
    }
    mz -= r * (p.yawDragBase + p.yawDragSpeed * speed)

    if (speed > 0.01) {
      fx -= (drag * u) / speed
      fy -= (drag * w) / speed
    }

    // --- Move. The road's slope pulls along the road.
    const ax = fx / p.mass
    const ay = fy / p.mass
    const mix = dt / p.loadLag
    st[AXF] += (ax - st[AXF]) * mix
    st[AYF] += (ay - st[AYF]) * mix
    car.ax += (ax - car.ax) * 0.25
    car.ay += (-ay - car.ay) * 0.25
    const pull = -G * path.slope
    st[VX] += (ax * sin + ay * cos + pull * Math.sin(path.yaw)) * dt
    st[VZ] += (ax * cos - ay * sin + pull * Math.cos(path.yaw)) * dt
    car.yawRate = clamp(r + (mz / p.inertia) * dt, -9, 9)
    // At rest with nothing pressed the car is held: no creeping downhill, no shiver.
    if (throttle < 0.02 && speed < 0.25 && Math.abs(car.yawRate) < 0.3) {
      st[VX] = st[VZ] = car.yawRate = 0
      omega.fill(0)
    }
    car.x += st[VX] * dt
    car.z += st[VZ] * dt
    car.yaw += car.yawRate * dt

    st[MOVED] = speed * dt
    this.locate()
    car.hit = 0
    this.walls()
    this.surfaces()

    if (!(Math.abs(car.x) + Math.abs(car.z) + Math.abs(car.yaw) + Math.abs(st[VX]) + Math.abs(st[VZ]) + omega[0] + omega[1] + omega[2] + omega[3] < 1e7)) {
      // Cannot happen with a sane spec; a lost car is still worse than a stopped one.
      this.reset(car.s, car.lat, 0)
      return
    }
    const s2 = Math.sin(car.yaw)
    const c2 = Math.cos(car.yaw)
    car.v = st[VX] * s2 + st[VZ] * c2
    car.vLat = -(st[VX] * c2 - st[VZ] * s2)
    car.spin = (car.spin + omega[FL] * dt) % (TAU * 1000)
    st[SHAKE] = kerbs * p.kerbLift * 0.25 * Math.min(1, speed / 15)
    this.pose()
  }

  /**
   * Too fast for the road ahead? Sets st[CAP], the most throttle allowed, and st[HELP], the brake to add. Someone who brakes for
   * themselves earns the higher limit, st[OWN], and keeps it until the car has to save them. Until the first corner nobody knows which
   * sort they are: they start part of the way, so that the coach's call to brake comes before the help does.
   */
  private slowDown() {
    const { m, p, st, path, help } = this
    const h = p.help
    const { car } = this
    // Speed along the road: going backwards or sideways is nothing to do with the next bend.
    const along = st[VX] * Math.sin(path.yaw) + st[VZ] * Math.cos(path.yaw)
    let ask = 0
    let cap = 1
    if (along > h.from && car.v > 0 && !this.reverse) {
      if (st[BRAKE] > 0.15) st[OWN] = Math.min(1, st[OWN] + STEP / 0.08)
      // The limit where the brakes will have bitten, and how quickly it is falling there.
      const i = Math.floor((car.s + along * 0.05) / m.step) % m.n
      const j = Math.floor((car.s + along * 0.15) / m.step) % m.n
      const a = help!.easy[i] + (help!.hard[i] - help!.easy[i]) * st[OWN]
      const b = help!.easy[j] + (help!.hard[j] - help!.easy[j]) * st[OWN]
      const over = along - a
      const fall = Math.max(0, a - b) * 10
      const near = smoothstep(-2.5, 0, over)
      ask = clamp(((fall * near + over * 5) * p.mass) / p.brakeForce - 0.04, 0, 1)
      cap = clamp(0.35 - over * 0.45 - fall * near * 0.1, 0, 1)
      if ((over > 4 || (over > 0 && st[OWN] <= h.fresh)) && st[THROTTLE] > 0.5) st[OWN] = Math.max(0, st[OWN] - STEP / 0.3)
    }
    const d = ask - st[HELP]
    st[HELP] += clamp(d, -STEP / h.offS, STEP / h.onS)
    st[CAP] = cap
  }

  /**
   * Steering help. Sets st[LEAN], the angle added to the front wheels (+ = left). It looks about half a second ahead for the way the road goes and
   * only ever adds to what the player is doing: more of the same, or a little when they do nothing. A wheel turned the other way switches it
   * off within a few hundredths of a second. It keeps most of the player's own distance from the line, so another line stays another line.
   */
  private leanIn() {
    const { m, p, st, path, car } = this
    const h = p.lean
    const lean = this.lean!
    const speed = Math.sqrt(st[VX] * st[VX] + st[VZ] * st[VZ])
    let ask = 0
    let quick = 1
    let grass = 0
    for (let i = 0; i < 4; i++) if (car.wheels[i] === 'verge') grass++
    // Off the road the player finds their own way back; it returns gently once they have.
    if (grass > 1) st[AWAY] = h.backS
    else if (st[AWAY] > 0) st[AWAY] -= STEP
    const along = st[VX] * Math.sin(path.yaw) + st[VZ] * Math.cos(path.yaw)
    const ahead = st[VX] * Math.sin(car.yaw) + st[VZ] * Math.cos(car.yaw)
    if (speed > h.from && !this.reverse && ahead > speed * 0.8 && along > speed * 0.8) {
      const way = Math.atan2(st[VX], st[VZ])
      // Where the car would like to be a moment from now, seen from where it is.
      const far = clamp(speed * h.lookS, 10, 45)
      const f = (car.s + far) / m.step
      const fl = Math.floor(f)
      const t = f - fl
      const i = fl % m.n
      const j = (fl + 1) % m.n
      const edge = p.halfWidth + h.margin
      const aside = car.lat - lean[Math.floor(car.s / m.step) % m.n]
      const goal = lean[i] + (lean[j] - lean[i]) * t + aside * h.keep
      const lat = Math.max(Math.min(goal, Math.max(lean[i], m.halfR[i] - edge)), Math.min(lean[i], edge - m.halfL[i]))
      const yaw = m.yaw[i] + (j === 0 ? 0 : (m.yaw[j] - m.yaw[i]) * t)
      const dx = m.x[i] + (m.x[j] - m.x[i]) * t - Math.cos(yaw) * lat - car.x
      const dz = m.z[i] + (m.z[j] - m.z[i]) * t + Math.sin(yaw) * lat - car.z
      // The bend that gets there, and the angle of the front wheels that holds it.
      const k = (2 * Math.sin(Math.atan2(dx, dz) - way)) / Math.max(6, Math.sqrt(dx * dx + dz * dz))
      const load = p.mass * G + 0.5 * p.rho * p.downArea * speed * speed
      const hold = (Math.min(p.gripFront, p.gripRear) * load * Math.exp(-p.loadSense * Math.log(load / 4 / p.refLoad))) / p.mass
      const use = clamp((speed * speed * k) / hold, -h.grip, h.grip)
      const slip = Math.tan(Math.asin(use) / p.shape) / this.curveB
      const good = (p.toFront + p.toRear) * k + slip * (p.peakFront - p.peakRear)
      const most = ((p.toFront + p.toRear) * hold) / (speed * speed) + p.peakFront - p.peakRear + 0.05
      const gap = good - st[STEER]
      // How far the wheel is turned the way the help would push: below nothing = against it.
      const agree = (st[STEER] * Math.sign(gap)) / most
      const calm = 1 - smoothstep(0.6, 1.1, Math.abs(st[SIDE]) / p.peakRear)
      const back = 1 - clamp(st[AWAY] / h.backS, 0, 1)
      const room = smoothstep(-h.against, 0, agree) * (h.idle + (1 - h.idle) * smoothstep(0, 0.12, agree))
      // Already on the inside of the line: leaning further in would only spoil the player's own way round.
      const past = 1 - smoothstep(0, h.past, -aside * Math.sign(gap))
      ask = clamp(gap * h.share, -h.most * most, h.most * most) * room * past * calm * back * smoothstep(h.from, h.from + 6, speed)
      if (agree < 0 || calm < 0.5) quick = 4
    }
    if (ask * st[LEAN] <= 0) quick = 4
    st[LEAN] += (ask - st[LEAN]) * Math.min(1, (STEP / h.easeS) * quick)
    // Past their peak the front tyres turn the car less, not more: the help stops short of it, whatever the player asks for.
    const to = st[LEAN] < 0 ? -1 : 1
    const spare = h.peak * p.peakFront - to * (st[STEER] - st[NOSE])
    if (to * st[LEAN] > spare) st[LEAN] = to * Math.max(0, spare)
  }

  /** Automatic or manual gears. A change that would over-rev the engine is refused. */
  private shift(c: Controls) {
    const { car, p, st } = this
    const road = st[ROAD]
    if (this.reverse) return
    if (car.gear < 1) car.gear = 1
    if (st[WAIT] > 0) st[WAIT] -= STEP
    if (this.assists.autoGears) {
      if (st[WAIT] > 0) return
      // Road speed, not wheel speed, so wheelspin does not hunt through the box.
      const rpm = road * p.gears[car.gear - 1]
      if (car.gear < 8 && rpm > p.shiftUpAt && st[THROTTLE] > 0.05 && st[BRAKE] < 0.05) {
        car.gear++
        st[CUT] = p.shiftCutS
        st[WAIT] = 0.12
      } else if (car.gear > 1 && road * p.gears[car.gear - 2] < p.shiftDownTo) {
        car.gear--
        st[WAIT] = 0.07
      }
    } else if (c.shiftUp !== c.shiftDown) {
      // Controls are held for several steps of physics; one press is one gear.
      if (st[PRESS] === 0) {
        if (c.shiftUp && car.gear < 8) {
          car.gear++
          st[CUT] = p.shiftCutS
        } else if (c.shiftDown && car.gear > 1 && road * p.gears[car.gear - 2] < p.limiter) car.gear--
      }
      st[PRESS] = 1
    } else st[PRESS] = 0
  }

  private inZone(s: number): boolean {
    const z = this.zones
    for (let i = 0; i < z.length; i++) {
      const a = z[i].startS
      const b = z[i].endS
      if (a <= b ? s >= a && s <= b : s >= a || s <= b) return true
    }
    return false
  }

  /** Nearest point of the centreline, found from the last one only: the other level of a crossing is never looked at. */
  private locate() {
    const { car, m, path, st } = this
    let s = car.s
    const reach = st[MOVED] * 8 + 0.02
    for (let it = 0; it < 3; it++) {
      st[AT] = s
      this.frame()
      const dx = car.x - path.x
      const dz = car.z - path.z
      const sn = Math.sin(path.yaw)
      const cs = Math.cos(path.yaw)
      const along = dx * sn + dz * cs
      const lat = -dx * cs + dz * sn
      const d = clamp(along / Math.max(0.12, 1 + path.k * lat), -reach, reach)
      s += d
      if (Math.abs(d) < 1e-7) break
    }
    if (s >= m.length) s -= m.length
    else if (s < 0) s += m.length
    if (s >= m.length) s = 0
    st[AT] = s
    this.frame()
    car.s = s
    car.lat = -(car.x - path.x) * Math.cos(path.yaw) + (car.z - path.z) * Math.sin(path.yaw)
  }

  /** samplePath() at st[AT], within one lap either way. Written out here because a number passed to a call is a heap object. */
  private frame() {
    const { m, path, st } = this
    const u = st[AT] / m.step
    const fl = Math.floor(u)
    const f = u - fl
    const lap = fl < 0 ? -1 : fl >= m.n ? 1 : 0
    const i = fl - lap * m.n
    const j = i + 1 === m.n ? 0 : i + 1
    const h = i === 0 ? m.n - 1 : i - 1
    const q = j + 1 === m.n ? 0 : j + 1
    // Catmull-Rom weights.
    const a = 0.5 * f * (f * (2 - f) - 1)
    const b = 1 + 0.5 * f * f * (3 * f - 5)
    const c = 0.5 * f * (f * (4 - 3 * f) + 1)
    const d = 0.5 * f * f * (f - 1)
    path.x = a * m.x[h] + b * m.x[i] + c * m.x[j] + d * m.x[q]
    path.y = a * m.y[h] + b * m.y[i] + c * m.y[j] + d * m.y[q]
    path.z = a * m.z[h] + b * m.z[i] + c * m.z[j] + d * m.z[q]
    path.yaw = m.yaw[i] + (m.yaw[j] + (j === 0 ? m.turn : 0) - m.yaw[i]) * f + lap * m.turn
    path.slope = m.slope[i] + (m.slope[j] - m.slope[i]) * f
    path.k = m.k[i] + (m.k[j] - m.k[i]) * f
  }

  private wallAt(a: Float32Array, s: number): number {
    const { m } = this
    const f = s / m.step
    const fl = Math.floor(f)
    const i = ((fl % m.n) + m.n) % m.n
    const j = i + 1 === m.n ? 0 : i + 1
    return a[i] + (a[j] - a[i]) * (f - fl)
  }

  /** The verge ends in a wall. Each corner of the car that is past it is pushed back and loses the speed it had into it. */
  private walls() {
    const { car, m, p, path, st } = this
    const reach = p.nose + p.halfWidth
    const wl = this.wallAt(m.vergeL, car.s)
    const wr = this.wallAt(m.vergeR, car.s)
    if (car.lat > -wl + reach + 4 && car.lat < wr - reach - 4) return
    const turn = car.yaw - path.yaw
    const se = Math.sin(turn)
    const ce = Math.cos(turn)
    const sn = Math.sin(path.yaw)
    const cs = Math.cos(path.yaw)
    let fix = 0
    for (let i = 0; i < 4; i++) {
      const f = i < 2 ? p.nose : -p.tail
      const l = (i & 1) === 0 ? p.halfWidth : -p.halfWidth
      // This corner in the road's axes: a along, b to the right.
      const a = f * ce - l * se
      const b = -f * se - l * ce
      const at = car.s + a / Math.max(0.3, 1 + path.k * car.lat)
      const lat = car.lat + b + (path.k * a * a) / 2
      const right = lat > 0
      const wall = right ? m.vergeR : m.vergeL
      const limit = this.wallAt(wall, at)
      const over = Math.abs(lat) - limit
      if (over <= 0) continue
      fix = right ? Math.min(fix, -over) : Math.max(fix, over)
      // Normal pointing back on to the road, in road axes turned with the bend, then in world axes.
      const grad = clamp((this.wallAt(wall, at + 1) - this.wallAt(wall, at - 1)) / 2, -1, 1)
      const size = Math.sqrt(1 + grad * grad)
      const bend = path.k * a
      const side = right ? -1 : 1
      const nt = (grad + side * bend) / size
      const nr = (side - grad * bend) / size
      const nx = nt * sn - nr * cs
      const nz = nt * cs + nr * sn
      // Corner position and speed in world axes (r x offset, + = left).
      const ox = a * sn - b * cs
      const oz = a * cs + b * sn
      const vx = st[VX] + car.yawRate * oz
      const vz = st[VZ] - car.yawRate * ox
      const into = vx * nx + vz * nz
      if (into >= 0) continue
      const armN = oz * nx - ox * nz
      const jn = (-(1 + p.wallBounce) * into) / (1 / p.mass + (armN * armN) / p.inertia)
      const tx = -nz
      const tz = nx
      const armT = oz * tx - ox * tz
      const jt = clamp(-(vx * tx + vz * tz) / (1 / p.mass + (armT * armT) / p.inertia), -p.wallFriction * jn, p.wallFriction * jn)
      st[VX] += (jn * nx + jt * tx) / p.mass
      st[VZ] += (jn * nz + jt * tz) / p.mass
      car.yawRate = clamp(car.yawRate + (jn * armN + jt * armT) / p.inertia, -5, 5)
      if (-into > 0.4 && -into > car.hit) car.hit = -into
    }
    if (fix !== 0) {
      // Pushing against a wall at a crawl: the car swings the way the wheel is turned, so there is a way out without reversing.
      if (this.assists.stability && !this.reverse && st[THROTTLE] > 0.2 && st[MOVED] < 4 * STEP) {
        const to = (car.steer / p.lock) * p.wallSwing
        if (Math.abs(to) > 0.1) car.yawRate += clamp(to - car.yawRate, -20 * STEP, 20 * STEP)
      }
      car.lat += fix
      car.x -= cs * fix
      car.z += sn * fix
    }
  }

  /** What each wheel stands on. */
  private surfaces() {
    const { car, m, p, path } = this
    const turn = car.yaw - path.yaw
    const se = Math.sin(turn)
    const ce = Math.cos(turn)
    for (let i = 0; i < 4; i++) {
      const f = this.px[i]
      const l = this.py[i]
      const a = f * ce - l * se
      const s = car.s + a
      const lat = car.lat - f * se - l * ce + (path.k * a * a) / 2
      const right = lat > 0
      const past = Math.abs(lat) - this.wallAt(right ? m.halfR : m.halfL, s)
      let on: Surface = 'road'
      if (past > 0) {
        const kerb = this.wallAt(right ? m.kerbR : m.kerbL, s)
        on = kerb > 0.12 && past < p.kerbWidth * kerb ? 'kerb' : m.paved ? 'paving' : 'verge'
      }
      car.wheels[i] = on
      this.ground[i] = on === 'road' || on === 'paving' ? 1 : on === 'kerb' ? p.kerbGrip : p.vergeGrip
      this.slow[i] = on === 'verge' ? p.vergeDrag : 0
    }
  }

  /** Height and attitude, for drawing only. */
  private pose() {
    const { car, m, path, st } = this
    const half = car.lat > 0 ? this.wallAt(m.halfR, car.s) : this.wallAt(m.halfL, car.s)
    const fall = Math.max(0, Math.abs(car.lat) - half) * 0.03
    const shake = st[SHAKE]
    const buzz = shake * Math.sin(st[BUZZ])
    const turn = car.yaw - path.yaw
    car.y = path.y - fall + buzz
    // + pitch = nose up, + roll = leaning left. Turning right leans the car left.
    car.pitch = Math.atan(path.slope * Math.cos(turn)) + clamp(st[AXF], -50, 20) * 0.00035 + buzz * 0.3
    car.roll = Math.atan(path.slope * Math.sin(turn)) + clamp(-st[AYF], -50, 50) * 0.00045 + shake * 0.5 * Math.sin(st[BUZZ] * 2 + 1)
  }
}

// Slots of `st`: world velocity, lagged accelerations (forward, left), timers.
const VX = 0
const VZ = 1
const AXF = 2
const AYF = 3
const BUZZ = 4
const HOLD = 5
const CUT = 6
const WAIT = 7
const PRESS = 8
const ROAD = 9
const THROTTLE = 10
const BRAKE = 11
const MOVED = 12
const SHAKE = 13
const AT = 14
const GRIP = 15
// Brake help: the brake it adds, the most throttle it allows, and how far the player has shown they brake for themselves.
const HELP = 16
const CAP = 17
const OWN = 18
// Steering help: the angle it adds; wheel angle asked for and the rear's and front's slip angles, handed to leanIn(); time until it is back after the grass.
const LEAN = 19
const STEER = 20
const SIDE = 21
const AWAY = 22
const NOSE = 23

/** Share of peak power at this rpm: flat at the top, falling away below 10,500. */
function powerAt(rpm: number): number {
  const x = clamp(rpm / 10500, 0, 1)
  return x * (2 - x) * 0.55 + x * 0.45
}
