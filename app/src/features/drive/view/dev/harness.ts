// Dev only. Drives the view with a scripted car, so every picture can be taken again exactly. Open
// /src/features/drive/view/dev/index.html?play on the dev server to watch it; shoot.mjs drives it for screenshots and timings.
import '@fontsource/saira-condensed/latin-800.css'
import { clamp, damp, mod, smoothstep, wrapAngle } from '../../../replay/onboard/math'
import { newPathPoint, sampleArray, samplePath } from '../../../replay/onboard/track'
import { createCoach } from '../../coach'
import { loadDriveTrack, loadGhost } from '../../core/loader'
import type { CarSim, CoachLevel, CoachPlan, DriveCamera, GhostPose, LoadedTrack, Verdict } from '../../core/types'
import { groundY } from '../ground'
import { DriveStage } from '../stage'

const at = newPathPoint()

/** Scripted, not simulated: the racing line at the line model's speed, with whatever is added on top. */
class Actor {
  readonly car: CarSim = {
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, v: 0, vLat: 0, yawRate: 0, ax: 0, ay: 0, steer: 0, spin: 0, gear: 5, rpm: 11000,
    throttle: 0, brake: 0, drsOpen: 0, drsAllowed: false, s: 0, lat: 0, slipFront: 0.4, slipRear: 0.4,
    wheels: ['road', 'road', 'road', 'road'], hit: 0,
  }
  s = 0
  speed = 0
  /** Nose relative to the direction of travel, + = left. */
  slip = 0
  /** Metres right of the racing line. */
  offset = 0
  follow = true
  slide = 0
  private travel = 0
  plan: CoachPlan | null = null
  pace = 1
  constructor(private readonly t: LoadedTrack, private readonly line: DriveStage['line']) {}

  put(s: number, speed: number, offset = 0) {
    this.s = s
    this.speed = speed
    this.offset = offset
    this.slip = this.slide = 0
    this.follow = true
    this.car.hit = 0
    this.travel = this.heading(s)
    this.step(0)
  }

  target(s: number) {
    return Math.min(94, sampleArray(this.t.model, (this.plan ?? this.line).v, s) * (this.plan ? this.pace : 1))
  }

  private heading(s: number) {
    const m = this.t.model
    samplePath(m, s, at)
    const d = (sampleArray(m, (this.plan ?? this.line).lat, s + 2) - sampleArray(m, (this.plan ?? this.line).lat, s - 2)) / 4
    return at.yaw - Math.atan(d)
  }

  step(dt: number) {
    const { car } = this
    const m = this.t.model
    const was = this.speed
    if (this.follow) this.speed = this.target(this.s)
    this.s += this.speed * dt
    const lat = sampleArray(m, (this.plan ?? this.line).lat, this.s) + this.offset
    samplePath(m, this.s, at)
    car.x = at.x - Math.cos(at.yaw) * lat
    car.z = at.z + Math.sin(at.yaw) * lat
    car.s = mod(this.s, m.length)
    car.lat = lat
    car.y = groundY(m, this.s, lat)
    const h = this.heading(this.s)
    const rate = dt > 0 ? wrapAngle(h - this.travel) / dt : 0
    this.travel = h
    car.yaw = h + this.slip
    car.v = this.speed * Math.cos(this.slip)
    // Nose to the left of travel means moving to the right of the nose.
    car.vLat = this.speed * Math.sin(this.slip)
    car.yawRate = rate
    car.ax = dt > 0 ? damp(car.ax, (this.speed - was) / dt, 0.05, dt) : 0
    car.ay = damp(car.ay, -rate * this.speed, 0.08, dt)
    samplePath(m, this.s, at)
    const rel = car.yaw - at.yaw
    car.pitch = Math.atan(at.slope * Math.cos(rel)) + clamp(car.ax, -50, 20) * 0.00035
    car.roll = Math.atan(at.slope * Math.sin(rel)) - clamp(car.ay, -50, 50) * 0.00045
    car.brake = car.ax < -4 ? clamp(-car.ax / 40, 0, 1) : 0
    car.throttle = car.ax > 0 ? 1 : 0
    car.steer = clamp(Math.atan(3.6 * at.k) * 1.4 - this.slip * 0.9, -0.35, 0.35)
    car.spin += (this.speed * dt) / 0.36
    car.drsOpen = car.s > 5650 || car.s < 600 ? 1 : 0
    car.slipFront = 0.5 + this.slide * 0.5
    car.slipRear = 0.5 + this.slide * 1.4
    const half = lat < 0 ? sampleArray(m, m.halfL, this.s) : sampleArray(m, m.halfR, this.s)
    const kerb = sampleArray(m, lat < 0 ? m.kerbL : m.kerbR, this.s)
    for (let w = 0; w < 4; w++) {
      const past = Math.abs(lat + (w % 2 ? 0.8 : -0.8)) - half
      car.wheels[w] = past < 0 ? 'road' : kerb > 0.12 && past < 1.35 * kerb ? 'kerb' : m.paved ? 'paving' : 'verge'
    }
  }
}

async function main() {
  const host = document.getElementById('host')!
  const q = new URLSearchParams(location.search)
  const track = await loadDriveTrack(q.get('race') ?? '2023_16')
  const rival = await loadGhost(q.get('race') ?? '2023_16', q.get('driver') ?? 'VER')
  const coach = createCoach(track)
  let level: CoachLevel = (q.get('coach') as CoachLevel) ?? 'off'
  const make = (camera: DriveCamera = 'chase', calm = q.has('calm')) => {
    const v = new DriveStage(host, track, { color: q.get('color') ?? '#cfe0f5', number: 7, code: 'YOU', ghostColor: '#6ea8ff', ghostKind: 'self', calm, camera })
    v.resize(host.clientWidth, host.clientHeight)
    v.setCoach(coach.plan, level)
    return v
  }
  let view = make((q.get('camera') as DriveCamera) ?? 'chase')
  const actor = new Actor(track, view.line)
  actor.put(0, 60)
  const ghost: GhostPose = { s: 0, lat: 0, v: 0, brake: false, drs: false }
  let gap: number | null = null

  /** Show the ghost `gap` metres ahead, on its own recorded line. */
  const ghostNow = () => {
    if (gap === null) return null
    const want = mod(actor.s + gap, track.model.length)
    let i = 0
    while (i < rival.s.length - 2 && rival.s[i + 1] < want) i++
    const f = clamp((want - rival.s[i]) / Math.max(1e-6, rival.s[i + 1] - rival.s[i]), 0, 1)
    ghost.s = want
    ghost.lat = rival.lat[i] + (rival.lat[i + 1] - rival.lat[i]) * f
    ghost.v = rival.v[i]
    ghost.brake = rival.brake[i] === 1
    return ghost
  }
  const draw = (dt: number) => {
    if (level !== 'off') view.coachNow(quiet ? null : coach.update(actor.car, dt))
    view.render(actor.car, ghostNow(), dt)
  }
  let quiet = false

  const api = {
    get view() { return view },
    actor, track,
    advice: coach,
    coach(l: CoachLevel) {
      level = l
      view.setCoach(coach.plan, l)
    },
    hush: (on: boolean) => (quiet = on),
    /** Follow the coach's own line, times `pace` in speed. */
    copy(pace: number | null) {
      actor.plan = pace === null ? null : coach.plan
      actor.pace = pace ?? 1
    },
    setGap: (g: number | null) => (gap = g),
    draw,
    /** Arrive at s having driven the last `run` metres, so every spring has settled. */
    arrive(s: number, run = 160, offset = 0, dt = 1 / 60) {
      actor.put(s - run, actor.target(s - run), offset)
      view.cam.cut()
      coach.reset()
      let n = 0
      while (actor.s < s && n++ < 2000) {
        actor.step(dt)
        draw(dt)
      }
    },
    /** `fn` runs before each step with the seconds since the start. */
    run(seconds: number, fn?: (t: number) => void, dt = 1 / 60) {
      const out: { t: number; heading: number; yaw: number; x: number; y: number; z: number; cut: boolean }[] = []
      for (let t = 0; t < seconds; t += dt) {
        fn?.(t)
        actor.step(dt)
        draw(dt)
        const p = view.pose
        out.push({ t, heading: view.cam.heading, yaw: p.yaw, x: p.x, y: p.y, z: p.z, cut: view.cam.cutNow })
      }
      return out
    },
    /** Cross the line, then go on for `after` seconds. */
    flash(v: Verdict, after: number) {
      const L = track.model.length
      api.arrive(L, 200)
      view.lapFlash(v)
      api.run(after)
    },
    slideAt(s: number, angle: number) {
      api.arrive(s, 160)
      actor.follow = false
      return api.run(0.75, (t) => {
        const k = smoothstep(0, 0.4, t)
        actor.slip = angle * k
        actor.slide = k
      })
    },
    spinAt(s: number, turns: number, seconds = 2.2) {
      api.arrive(s, 160)
      actor.follow = false
      const v0 = actor.speed
      return api.run(seconds, (t) => {
        const k = clamp(t / seconds, 0, 1)
        actor.slip = turns * Math.PI * 2 * smoothstep(0, 1, k)
        actor.slide = 1
        actor.speed = v0 * (1 - k)
      })
    },
    remount(times: number) {
      const seen: number[] = []
      for (let i = 0; i < times; i++) {
        view.dispose()
        view = make()
        draw(1 / 60)
        seen.push(document.querySelectorAll('canvas').length)
      }
      return seen
    },
    /** A lap in real time on the display's own clock. */
    lap(seconds = 100) {
      return new Promise<Record<string, unknown>>((done) => {
        const gaps: number[] = []
        /** Which frame, how long, and how much of it was this code. */
        const slow: number[][] = []
        const cpu: number[] = []
        let calls = 0
        let tris = 0
        let last = 0
        let start = 0
        actor.put(0, actor.target(0))
        const L = track.model.length
        const frame = (now: number) => {
          if (!start) start = now
          const dt = last ? (now - last) / 1000 : 1 / 60
          if (last) gaps.push(now - last)
          if (last && now - last > 25) slow.push([gaps.length, Math.round(now - last), Math.round(cpu[cpu.length - 1])])
          last = now
          actor.step(Math.min(dt, 0.1))
          draw(dt)
          cpu.push(view.stats.cpuMs)
          calls = Math.max(calls, view.stats.calls)
          tris = Math.max(tris, view.stats.triangles)
          if (actor.s < L && now - start < seconds * 1000) return requestAnimationFrame(frame)
          gaps.sort((a, b) => a - b)
          cpu.sort((a, b) => a - b)
          const pc = (a: number[], k: number) => a[Math.min(a.length - 1, Math.floor(a.length * k))]
          done({
            frames: gaps.length, metres: actor.s, gap50: pc(gaps, 0.5), gap99: pc(gaps, 0.99), gapMax: pc(gaps, 1), slow, over20: gaps.filter((g) => g > 20).length,
            cpu50: pc(cpu, 0.5), cpu99: pc(cpu, 0.99), cpuMax: pc(cpu, 1), calls, tris, dpr: view.stats.dpr,
          })
          return 0
        }
        requestAnimationFrame(frame)
      })
    },
  }
  ;(window as unknown as { drive: typeof api }).drive = api
  window.addEventListener('resize', () => view.resize(host.clientWidth, host.clientHeight))
  draw(1 / 60)
  await view.ready
  document.title = 'ready'
  if (q.has('play')) {
    gap = 14
    window.addEventListener('keydown', (e) => {
      if (e.key === 'c') view.setCamera((['chase', 'far', 'onboard'] as const)[Math.floor(Math.random() * 3)])
      if (e.key === 'g') view.setGuide(true)
    })
    for (;;) await api.lap()
  }
}
void main()
