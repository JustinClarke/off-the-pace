// The sound of the car, computed sample by sample in an AudioWorklet. Loaded as text (?raw) and started from a Blob, so no build step
// touches it: plain JavaScript only, no imports. Nothing here is recorded.
//
// Inputs arrive as k-rate parameters and are smoothed here, per 128-sample block with straight-line ramps between blocks, so a parameter
// that jumps at 60 Hz makes no click and no zipper noise. Nothing in render() allocates.

const TAU = Math.PI * 2

/** Level of each part of the mix, 1 = as designed. The first place to turn when something is too loud. */
const MIX = { engine: 1, whine: 1, wind: 1, tyres: 1, kerb: 1, verge: 1, hit: 1, cue: 1 }

/** How far (0..1) other sounds push the engine down. */
const DUCK_CUE = 0.5
const DUCK_TYRES = 0.4

/**
 * A 90 degree V6 with three crank pins fires unevenly: 90, 150, 90, 150.. degrees of the 720 degree cycle. That puts a growl at 1.5 times
 * crank speed under the main note at 3 times.
 */
const FIRE = [0, 90 / 720, 240 / 720, 330 / 720, 480 / 720, 570 / 720, 1]
/** Cylinders are never quite equal. More spread = rougher, and more of a 100 Hz flutter. */
const CYLINDER = [1, 0.975, 1.02, 0.985, 1.012, 0.97]

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const flush = (v) => (v > 1e-15 || v < -1e-15 ? v : 0)

/** Two-pole resonator (state variable, stable at any setting used here). run() is the band-pass; .low the low-pass. */
class Band {
  constructor(f, q, sr) { this.a = 0; this.b = 0; this.low = 0; this.g = 0.1; this.k = 1; this.d = 1; if (f) this.tune(f, q, sr) }
  tune(f, q, sr) { this.g = Math.tan(Math.PI * Math.min(f, sr * 0.45) / sr); this.k = 1 / q; this.d = 1 / (1 + this.g * (this.g + this.k)) }
  run(x) {
    const v1 = (this.a + this.g * (x - this.b)) * this.d
    const v2 = this.b + this.g * v1
    this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b
    this.low = v2
    return v1 * this.k
  }
  rest() { this.a = flush(this.a); this.b = flush(this.b) }
}

/**
 * Signals to the driver: struck notes, all from one five-note scale (E major) so any two agree.
 * One note: [start s, Hz, level, ring s, brightness 0..1]. Good news climbs; slower is one soft low chord; void is a dull wooden double knock.
 */
const E4 = 329.63, B4 = 493.88, E5 = 659.26, GS5 = 830.61, B5 = 987.77, CS6 = 1108.73, E6 = 1318.51, GS6 = 1661.22, B6 = 1975.53, E7 = 2637.02
const CUES = {
  count: { notes: [[0, B5, 0.8, 0.05, 0.3]], duck: 0.18 },
  go: { notes: [[0, E6, 0.62, 0.16, 0.6], [0, B6, 0.42, 0.14, 0.3]], duck: 0.35 },
  void: { notes: [[0, E5, 0.75, 0.035, 0], [0, E4 * 1.5 * 1.414, 0.45, 0.03, 0], [0.13, B4, 0.85, 0.045, 0], [0.13, E4 * 1.414, 0.45, 0.035, 0]], duck: 0.35 },
  'sector-faster': { notes: [[0, B5, 0.55, 0.08, 0.5], [0.08, E6, 0.62, 0.18, 0.6]], duck: 0.35 },
  'sector-slower': { notes: [[0, GS5, 0.5, 0.14, 0.1], [0, CS6, 0.42, 0.13, 0.1]], duck: 0.3 },
  'lap-faster': { notes: [[0, E5, 0.5, 0.1, 0.5], [0.09, B5, 0.5, 0.12, 0.5], [0.18, E6, 0.55, 0.3, 0.6], [0.18, GS6, 0.28, 0.26, 0.3]], duck: 0.6 },
  'lap-slower': { notes: [[0, E5, 0.5, 0.2, 0.15], [0, B5, 0.36, 0.18, 0.1], [0.2, E5, 0.4, 0.28, 0.12], [0.2, GS5, 0.36, 0.28, 0.1]], duck: 0.55 },
  'lap-best': {
    notes: [[0, E5, 0.42, 0.12, 0.6], [0.075, GS5, 0.42, 0.13, 0.6], [0.15, B5, 0.45, 0.15, 0.6], [0.225, E6, 0.5, 0.2, 0.7],
      [0.36, E6, 0.42, 0.42, 0.6], [0.36, GS6, 0.34, 0.38, 0.5], [0.36, B6, 0.28, 0.34, 0.4], [0.5, E7, 0.13, 0.36, 0.2], [0.36, E5, 0.3, 0.38, 0.2]],
    duck: 1.1,
  },
}
/** Louder overtones of a struck bar: ratio, level, how much faster they fade. */
const BAR = [[1, 1, 1], [2.0, 0.34, 1.7], [3.93, 0.22, 4]]
const VOICES = 48
/** A sector and a lap often land together at the line. Within this many seconds only the lap speaks. */
const TOGETHER_S = 0.25

class Cues {
  constructor(sr) {
    this.sr = sr
    const f = () => new Float64Array(VOICES)
    this.c = f(); this.s = f(); this.rc = f(); this.rs = f(); this.env = f(); this.fall = f(); this.rise = f(); this.wait = new Int32Array(VOICES)
    this.live = 0
    this.sinceSector = 9; this.sinceLap = 9
    this.hold = 0
    this.fade = 1; this.fadeTo = 1
    this.next = null
  }

  play(name) {
    const cue = CUES[name]
    if (!cue) return
    const sector = name.startsWith('sector'), lap = name.startsWith('lap')
    if (sector && this.sinceLap < TOGETHER_S) return
    // Whatever is still ringing gives way quickly, then the new one starts: two never pile up.
    if (this.live > 0 && (this.fadeTo === 0 || this.sinceSector < TOGETHER_S || this.live + cue.notes.length * BAR.length > VOICES)) { this.fadeTo = 0; this.next = cue } else this.add(cue)
    if (sector) this.sinceSector = 0
    if (lap) this.sinceLap = 0
  }

  hush() { this.fadeTo = 0; this.next = null; this.hold = 0 }

  add(cue) {
    const sr = this.sr
    for (let n = 0; n < cue.notes.length; n++) {
      const [at, hz, level, ring, bright] = cue.notes[n]
      for (let b = 0; b < BAR.length; b++) {
        const f = hz * BAR[b][0]
        if (this.live >= VOICES || f > sr * 0.45 || (b > 0 && bright === 0)) continue
        const i = this.live++
        this.c[i] = 1; this.s[i] = 0
        this.rc[i] = Math.cos((TAU * f) / sr); this.rs[i] = Math.sin((TAU * f) / sr)
        this.env[i] = level * (b > 0 ? BAR[b][1] * bright : 1)
        this.fall[i] = Math.exp(-BAR[b][2] / (ring * sr))
        this.rise[i] = 0
        this.wait[i] = Math.round(at * sr)
      }
    }
    this.hold = Math.max(this.hold, cue.duck)
  }

  /** Once per block: times, and voices that have died away. */
  tick(dt) {
    this.sinceSector += dt; this.sinceLap += dt; this.hold = Math.max(0, this.hold - dt)
    if (this.fadeTo === 0 && this.fade < 0.002) {
      this.live = 0; this.fade = this.fadeTo = 1
      if (this.next) { this.add(this.next); this.next = null }
    }
    for (let i = this.live - 1; i >= 0; i--) {
      if (this.env[i] > 3e-5) continue
      const j = --this.live
      this.c[i] = this.c[j]; this.s[i] = this.s[j]; this.rc[i] = this.rc[j]; this.rs[i] = this.rs[j]
      this.env[i] = this.env[j]; this.fall[i] = this.fall[j]; this.rise[i] = this.rise[j]; this.wait[i] = this.wait[j]
    }
  }

  run(attack, fadeRate) {
    let y = 0
    const { c, s, rc, rs, env, fall, rise, wait } = this
    for (let i = 0; i < this.live; i++) {
      if (wait[i] > 0) { wait[i]--; continue }
      const cn = c[i] * rc[i] - s[i] * rs[i]
      s[i] = c[i] * rs[i] + s[i] * rc[i]; c[i] = cn
      if (rise[i] < 1) rise[i] = Math.min(1, rise[i] + attack)
      else env[i] *= fall[i]
      y += s[i] * env[i] * rise[i]
    }
    this.fade += (this.fadeTo - this.fade) * fadeRate
    return y * this.fade
  }
}

/**
 * The coach's three short sounds, heard a dozen times a lap each. They tell themselves apart by shape, not just by note: ready is one light
 * high tick, brake a firm low knock that sinks, power a soft note that climbs. The strikes above never bend, so none is taken for a sector.
 * from, to: Hz, moving over `glide` s. rise: s to full. hold: s before it fades. ring: s of fade. over: levels of overtones 2, 3, 4.
 */
const COACH = {
  'coach-ready': { from: E7, to: E7, glide: 0.001, rise: 0.0008, hold: 0.004, ring: 0.011, level: 0.3, over: [0.7, 0, 0] },
  'coach-brake': { from: 740, to: 392, glide: 0.05, rise: 0.0015, hold: 0.055, ring: 0.022, level: 0.36, over: [0.5, 0.55, 0.3] },
  'coach-power': { from: E5, to: E6, glide: 0.1, rise: 0.006, hold: 0.085, ring: 0.025, level: 0.26, over: [0.4, 0.12, 0] },
}
/** Asked for longer ago than this, a coach sound is dropped: a late braking point is worse than none. */
const COACH_LATE_S = 0.06
/** The other signals come first. While one is being given the coach says nothing, except that braking is only silenced by a lap. */
const COACH_GAP = { lap: 1.1, other: 0.3 }

/** At most one coach sound at a time, and nothing ever waits: a new one starts on the next block while the last fades out under it. */
class CoachCues {
  constructor(sr) {
    this.sr = sr
    this.now = { cue: null, age: 0, p: 0, out: 1 }
    this.was = { cue: null, age: 0, p: 0, out: 1 }
    this.quiet = 0; this.mute = 0
  }

  play(name) {
    if (this.mute > 0 || (this.quiet > 0 && name !== 'coach-brake')) return
    const v = this.was
    this.was = this.now; this.now = v
    v.cue = COACH[name]; v.age = 0; v.p = 0; v.out = 1
  }

  /** Another signal has begun. */
  yield(name) {
    if (name.startsWith('lap')) { this.mute = COACH_GAP.lap; this.stop() } else this.quiet = COACH_GAP.other
  }

  /** Fades what is sounding within a few milliseconds. */
  stop() { const v = this.was; this.was = this.now; this.now = v; v.cue = null }

  tick(dt) { this.quiet = Math.max(0, this.quiet - dt); this.mute = Math.max(0, this.mute - dt) }

  get live() { return this.now.cue !== null || this.was.cue !== null }

  run(fade) {
    this.was.out *= fade
    return this.voice(this.now) + this.voice(this.was)
  }

  voice(v) {
    const c = v.cue
    if (!c) return 0
    const t = v.age, k = Math.min(1, t / c.glide), o = c.over
    v.age += 1 / this.sr
    v.p += (c.from * Math.pow(c.to / c.from, k)) / this.sr
    if (v.p >= 1) v.p -= 1
    const env = Math.min(1, v.age / c.rise) * (t > c.hold ? Math.exp((c.hold - t) / c.ring) : 1) * v.out
    if (env < 3e-5) { v.cue = null; return 0 }
    const a = TAU * v.p
    return c.level * env * (Math.sin(a) + o[0] * Math.sin(2 * a) + o[1] * Math.sin(3 * a) + o[2] * Math.sin(4 * a))
  }
}

/** One axle's tyres. f: centre of the scrub, Hz. howl: note of a slide. chatter: Hz the tyre skips at while sliding, 0 = it does not. lockGain: a stopped wheel. */
class Axle {
  constructor(sr, f, howl, chatter, lockGain) {
    this.lockGain = lockGain; this.sr = sr; this.f = f; this.howl = howl; this.chatter = chatter
    this.scrub = 0; this.slide = 0; this.lock = 0; this.scrub0 = 0; this.slide0 = 0; this.lock0 = 0
    this.wob = 0; this.skip = 0; this.hz = howl; this.p = 0
    this.body = new Band(f, 0.9, sr); this.ring = new Band(howl, 9, sr); this.ring2 = new Band(howl * 2, 7, sr); this.tear = new Band(2400, 3, sr)
  }

  /** slip: 1 = the grip peak. */
  aim(slip, v, brake, noise, fast, slow) {
    const sr = this.sr, moving = smooth(2, 9, v)
    const locked = brake > 0.1 ? smooth(1.5, 4, slip) : 0
    const to = SCRUB(slip) * moving * (0.62 + 0.38 * Math.min(1, v / 60))
    const slide = smooth(0.98, 2.1, slip) * moving * (1 - 0.75 * locked)
    this.scrub0 = this.scrub; this.slide0 = this.slide; this.lock0 = this.lock
    this.scrub += (to - this.scrub) * (to > this.scrub ? fast : slow)
    this.slide += (slide - this.slide) * (slide > this.slide ? fast : slow)
    this.lock += (locked * moving - this.lock) * (locked > this.lock ? fast : slow)
    const x = clamp(slip - 1, 0, 2.5)
    this.wob += (noise - this.wob) * 0.05
    // The note sinks as the slide grows.
    this.hz = this.howl * (1.04 - 0.11 * x + 0.16 * this.wob + 0.1 * clamp(v / 80, 0, 1))
    this.body.tune(this.f * (0.85 + 0.35 * Math.min(1, v / 80)), 0.9, sr)
    this.ring.tune(this.hz, 9 - 2 * x, sr); this.ring2.tune(this.hz * 2.03, 7, sr)
    this.tear.tune(this.f * (2.3 + 0.35 * this.wob + 0.35 * Math.min(1, v / 80)), 3.2, sr)
  }

  run(t, w) {
    const scrub = this.scrub0 + (this.scrub - this.scrub0) * t
    if (scrub < 1e-4 && this.lock < 1e-4 && this.slide < 1e-4) return 0
    const slide = this.slide0 + (this.slide - this.slide0) * t, lock = this.lock0 + (this.lock - this.lock0) * t
    let y = scrub * this.body.run(w) * 0.62
    if (slide > 1e-4) {
      this.p += this.hz / this.sr
      if (this.p >= 1) this.p -= 1
      const tone = Math.sin(TAU * this.p + 0.7 * w)
      let howl = 0.075 * tone + 0.85 * this.ring.run(w) + 0.16 * this.ring2.run(w)
      if (this.chatter) {
        this.skip += this.chatter / this.sr
        if (this.skip >= 1) this.skip -= 1
        const k = 0.5 + 0.5 * Math.cos(TAU * this.skip)
        howl *= 0.35 + 0.95 * k * k
      }
      y += slide * howl
    }
    if (lock > 1e-4) y += lock * this.lockGain * (this.tear.run(w) + 0.08 * w)
    return y
  }
}
/** Loudness of the scrub: a whisper from 0.5, plain by 0.85, nearly full at the peak, so it rises while there is still time to act. */
function SCRUB(slip) { return slip > 0.5 ? 0.3 * smooth(0.5, 0.88, slip) + 0.45 * smooth(0.8, 1.08, slip) + 0.25 * smooth(1.05, 2, slip) : 0 }

class CarSynth {
  constructor(sr) {
    this.sr = sr
    this.mix = { ...MIX }
    this.rpm = 4500; this.rpmWas = 4500; this.flutter = 0; this.load = 0; this.speed = 0; this.brake = 0
    // engine
    this.cycle = 0; this.cyl = 0
    this.a1 = 0; this.a2 = 0; this.a3 = 0; this.b1 = 0; this.b2 = 0; this.b3 = 0; this.puff = 0
    this.pipe = new Float32Array(Math.ceil(sr * 0.00285)); this.pipeAt = 0; this.pipeLow = 0
    this.humpA = new Band(410, 1, sr); this.humpB = new Band(1080, 1.3, sr); this.humpC = new Band(2650, 1.4, sr); this.floor = new Band(95, 0.7, sr)
    this.gBody = 0; this.gBite = 0; this.gHiss = 0; this.gAir = 0
    this.wideL = new Float32Array(Math.ceil(sr * 0.0037)); this.wideAt = 0
    this.cutLeft = 0; this.kick = 0; this.blip = 0; this.lastShift = 0; this.lift = 0; this.wasLoad = 0; this.stutter = 0; this.over = 0
    // whines
    this.boost = 0; this.pTurbo = 0; this.pMotor = 0; this.pGear = 0; this.gTurbo = 0; this.gMotor = 0; this.gGear = 0; this.sTurbo = 0; this.sMotor = 0; this.sGear = 0
    this.sigh = new Band(3000, 1.2, sr); this.gSigh = 0
    // air
    this.windL = new Band(300, 0.7, sr); this.windR = new Band(300, 0.7, sr); this.gust = 0; this.gWind = 0
    // tyres
    this.front = new Axle(sr, 1150, 1330, 27, 0.7); this.rear = new Axle(sr, 520, 590, 0, 0.42)
    // ground
    this.kerbPhase = 0; this.kerbHit = 1; this.kerbL = 0; this.kerbR = 0; this.kerbBand = new Band(330, 1.1, sr); this.kerbClack = new Band(1250, 1.2, sr)
    this.vergeL = 0; this.vergeR = 0; this.vergeBand = new Band(260, 0.6, sr); this.lump = 0; this.lumpTo = 0; this.lumpIn = 0; this.stone = 0; this.stoneBand = new Band(3400, 3, sr)
    this.lastHit = 0; this.hitAge = 9; this.hitAmp = 0; this.hitPhase = 0; this.hitBand = new Band(420, 0.7, sr); this.crackBand = new Band(2300, 0.8, sr)
    this.cues = new Cues(sr); this.coach = new CoachCues(sr); this.duck = 0
    this.dcL = 0; this.dcR = 0; this.dcXL = 0; this.dcXR = 0
    // Limiter: 3 ms look-ahead.
    this.look = Math.ceil(sr * 0.003)
    this.bufL = new Float32Array(this.look); this.bufR = new Float32Array(this.look); this.at = 0
    this.need = new Float32Array(this.look).fill(1)
    this.lowNeed = 1; this.gain = 1
    this.seed = 22222
    this.first = true
  }

  noise() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0; return this.seed / 2147483648 }

  /** One of CUES or COACH, or 'hush' to stop them. late: seconds since it was asked for. */
  cue(name, late = 0) {
    if (name === 'hush') { this.cues.hush(); this.coach.stop() }
    else if (COACH[name]) { if (late <= COACH_LATE_S) this.coach.play(name) }
    else if (CUES[name]) { this.coach.yield(name); this.cues.play(name) }
  }

  /** p: rpm load brake speed slipF slipR kerbL kerbR vergeL vergeR shift hit hitAmp */
  render(p, L, R) {
    const sr = this.sr, n = L.length, dt = n / sr, mix = this.mix
    const rpm0 = this.rpmWas
    if (this.first) { this.first = false; this.rpm = this.rpmWas = p.rpm; this.lastShift = p.shift; this.lastHit = p.hit }

    // ---- one-shot events
    if (p.shift !== this.lastShift) {
      if (p.shift > this.lastShift) { this.cutLeft = 0.034; this.kick = -1 } else this.blip = 1
      this.lastShift = p.shift
    }
    if (p.hit !== this.lastHit) { this.lastHit = p.hit; this.hitAge = 0; this.hitAmp = clamp(p.hitAmp, 0, 1); this.hitPhase = 0 }

    // Revs fall faster than they climb back: a change up snaps, a change down swells.
    this.rpm += (clamp(p.rpm, 1500, 15000) - this.rpm) * rate(dt, this.blip > 0.3 ? 0.02 : 0.011)
    this.blip *= Math.exp(-dt / 0.055)
    const pedal = clamp(p.load, 0, 1)
    this.load += (Math.max(pedal, 0.75 * this.blip) - this.load) * rate(dt, 0.022)
    this.speed += (Math.abs(p.speed) - this.speed) * rate(dt, 0.07)
    this.brake += (clamp(p.brake || 0, 0, 1) - this.brake) * rate(dt, 0.03)
    // No engine holds a perfectly steady note.
    this.flutter += (this.noise() * 0.03 - this.flutter) * rate(dt, 0.09)
    const rpm = this.rpm * (1 + this.flutter + 0.022 * this.blip), load = this.load, v = this.speed
    const rev = clamp((rpm - 4000) / 8500, 0, 1)
    this.rpmWas = rpm

    // Lifting off at high revs leaves a second of unburnt fuel to pop.
    if (this.wasLoad > 0.55 && load < 0.25 && rev > 0.35) this.lift = 0.9
    if (load > 0.55) { this.wasLoad = load; this.lift = 0 } else if (load < 0.25) this.wasLoad = 0
    this.lift = Math.max(0, this.lift - dt)
    // On the limiter the spark is cut in bursts.
    const limited = p.rpm > 12250 && pedal > 0.4
    this.stutter = limited ? (this.stutter + 21 * dt) % 1 : 0

    // ---- engine tone for this block. Short pulses are bright: the pedal shortens them.
    const slowA = 1 / (2.5e-4 * sr) // seconds of the soft pulse
    const fastA = 1 / ((1.25e-4 - 0.72e-4 * load - 0.08e-4 * rev) * sr) // and of the hard one
    const ra = Math.exp(-slowA), rb = Math.exp(-fastA), rp = Math.exp(-1 / ((0.0009 - 0.0004 * load) * sr))
    const soft = 0.34 + 0.06 * load, hard = 0.07 + 1.25 * load * (0.75 + 0.25 * rev)
    const uneven = 0.22 - 0.09 * load
    const hiss = 0.35 + 0.65 * load
    const toBody = 0.85 - 0.25 * load, toBite = 0.6 + 0.9 * load, toAir = 0.25 + 1.75 * load
    const b0 = this.gBody, c0 = this.gBite, d0 = this.gAir, e = rate(dt, 0.02)
    this.gBody += (toBody - b0) * e; this.gBite += (toBite - c0) * e; this.gAir += (toAir - d0) * e
    const drive = 1.0 + 0.9 * load

    // ---- whines. Turbo: spins up and down slowly, heard most just after a lift. Motor: locked to the crank, plain when harvesting
    // under braking. Gears: follow road speed, so they climb steadily through every change.
    this.boost += (load * (0.35 + 0.65 * rev) - this.boost) * rate(dt, load > this.boost ? 0.4 : 0.55)
    const w0 = this.gTurbo, m0 = this.gMotor, g0 = this.gGear, q0 = this.gSigh
    const f0 = this.sTurbo, f1 = this.sMotor, f2 = this.sGear
    this.sTurbo = (2600 + 2900 * this.boost) * (1 + 0.05 * this.gust) / sr
    this.sMotor = ((rpm / 60) * 13.5) / sr
    this.sGear = (120 + 31 * v) / sr
    const harvest = (1 - smooth(0.02, 0.3, load)) * smooth(12, 30, v)
    this.gTurbo = 0.009 * this.boost * this.boost * mix.whine
    this.gMotor += ((0.004 * load + 0.0125 * harvest * (0.55 + 0.45 * this.brake)) * mix.whine - m0) * rate(dt, 0.06)
    this.gGear = 0.0085 * smooth(4, 45, v) * (0.5 + 0.5 * Math.max(load, this.brake)) * mix.whine
    this.gSigh = 0.05 * this.boost * (1 - load) * mix.whine
    this.sigh.tune(1500 + 2600 * this.boost, 1.2, sr)

    // ---- wind
    this.gust += (this.noise() - this.gust) * rate(dt, 0.16)
    const windF = 230 + 9.5 * v, wind0 = this.gWind
    this.windL.tune(windF * (1 + 0.5 * this.gust), 0.6, sr); this.windR.tune(windF * (1.09 - 0.5 * this.gust), 0.6, sr)
    this.gWind = 0.34 * Math.pow(Math.min(v, 100) / 90, 2) * (1 + 0.8 * this.gust) * mix.wind

    // ---- tyres
    const quick = rate(dt, 0.02), slow = rate(dt, 0.07)
    this.front.aim(p.slipF, v, p.brake || 0, this.noise(), quick, slow)
    this.rear.aim(p.slipR, v, p.brake || 0, this.noise(), quick, slow)
    const cry = Math.min(1, Math.max(this.front.scrub, this.front.slide, this.front.lock, this.rear.scrub, this.rear.slide, this.rear.lock))

    // ---- kerb and verge
    const rolling = smooth(2, 9, v)
    const kl0 = this.kerbL, kr0 = this.kerbR, vl0 = this.vergeL, vr0 = this.vergeR
    const ek = rate(dt, 0.012), ev = rate(dt, 0.03)
    this.kerbL += (clamp(p.kerbL, 0, 1) * rolling - kl0) * ek
    this.kerbR += (clamp(p.kerbR, 0, 1) * rolling - kr0) * ek
    this.vergeL += (clamp(p.vergeL, 0, 1) * rolling - vl0) * ev
    this.vergeR += (clamp(p.vergeR, 0, 1) * rolling - vr0) * ev
    // Teeth 1.5 m apart, held to a range that small speakers can still play as separate knocks.
    const kerbStep = clamp(v / 1.5, 7, 56) / sr
    const stones = (v * 1.1 * Math.max(this.vergeL, this.vergeR)) / sr

    // ---- who gives way
    const cues = this.cues
    const coach = this.coach
    cues.tick(dt); coach.tick(dt)
    const duck0 = this.duck
    const toDuck = Math.max(cues.hold > 0 ? DUCK_CUE : 0, DUCK_TYRES * cry, 0.3 * Math.max(this.kerbL, this.kerbR, this.vergeL, this.vergeR))
    this.duck += (toDuck - duck0) * rate(dt, toDuck > duck0 ? 0.012 : 0.16)
    const cueRise = 1 / (0.004 * sr), cueFade = 1 - Math.exp(-1 / (0.004 * sr)), coachFade = Math.exp(-1 / (0.003 * sr))

    const release = 1 - Math.exp(-1 / (0.12 * sr)), attack = 1 - Math.exp(-1 / (0.0007 * sr))
    const lumpRate = 1 - Math.exp(-1 / (0.006 * sr)), stoneFall = Math.exp(-1 / (0.004 * sr))
    const hitHere = this.hitAge < 1.4
    const pipe = this.pipe, wide = this.wideL

    for (let i = 0; i < n; i++) {
      const t = i / n
      const w = this.noise(), w2 = this.noise()

      // ---- engine: every firing sends a pulse down the pipe, no two the same
      const turn = (rpm0 + (rpm - rpm0) * t) / 120 / sr
      this.cycle += turn
      while (this.cycle >= FIRE[this.cyl + 1]) {
        const late = (this.cycle - FIRE[this.cyl + 1]) / turn + 0.35 * (1 + this.noise())
        this.cyl++
        if (this.cyl === 6) { this.cyl = 0; this.cycle -= 1 }
        let a = CYLINDER[this.cyl] * (1 + uneven * this.noise())
        let crack = 1
        if (this.cutLeft > 0) a *= 0.12
        else if (this.kick < 0) this.kick = 0.45
        if (this.stutter > 0.6) a *= 0.15
        if (this.kick > 0) { a *= 1 + this.kick; this.kick *= 0.93; if (this.kick < 0.01) this.kick = 0 }
        if (this.lift > 0 && load < 0.1 && this.noise() > 1 - 0.11 * this.lift) { a *= 2 + this.noise(); crack = 5 }
        // t^2 e^-t/a, entered at the exact moment of firing between two samples, so the note has no steps in it
        const ea = Math.exp(-late * slowA) * a * soft, eb = Math.exp(-late * fastA) * a * hard * (crack > 1 ? 3 : 1)
        this.a1 += ea; this.a2 += ea * late; this.a3 += ea * late * late
        this.b1 += eb; this.b2 += eb * late; this.b3 += eb * late * late
        this.puff += a * crack
      }
      if (this.cutLeft > 0) this.cutLeft -= 1 / sr
      const pulse = this.a3 * slowA * slowA + this.b3 * fastA * fastA + this.puff * w * 0.2 * hiss
      this.a3 = (this.a3 + 2 * this.a2 + this.a1) * ra; this.a2 = (this.a2 + this.a1) * ra; this.a1 *= ra
      this.b3 = (this.b3 + 2 * this.b2 + this.b1) * rb; this.b2 = (this.b2 + this.b1) * rb; this.b1 *= rb
      this.puff *= rp
      // the pipe: an echo of itself, turned over, a little duller each time
      this.pipeLow += (pipe[this.pipeAt] - this.pipeLow) * 0.35
      let x = pulse - 0.26 * this.pipeLow
      pipe[this.pipeAt] = x
      if (++this.pipeAt === pipe.length) this.pipeAt = 0
      this.floor.run(x)
      x -= this.floor.low
      const bite = c0 + (this.gBite - c0) * t
      let eng = 0.32 * x + (b0 + (this.gBody - b0) * t) * this.humpA.run(x) + bite * this.humpB.run(x) + (d0 + (this.gAir - d0) * t) * this.humpC.run(x)
      eng = (Math.tanh(eng * drive) / drive) * mix.engine

      const duck = 1 - (duck0 + (this.duck - duck0) * t)
      eng *= duck * ENGINE
      // A short delay out of step between the ears: width that vanishes, harmlessly, on one speaker.
      const side = wide[this.wideAt] * 0.22
      wide[this.wideAt] = eng
      if (++this.wideAt === wide.length) this.wideAt = 0

      this.pTurbo += f0 + (this.sTurbo - f0) * t; this.pMotor += f1 + (this.sMotor - f1) * t; this.pGear += f2 + (this.sGear - f2) * t
      if (this.pTurbo >= 1) this.pTurbo -= 1
      if (this.pMotor >= 1) this.pMotor -= 1
      if (this.pGear >= 1) this.pGear -= 1
      const whine = duck * (Math.sin(TAU * this.pTurbo + 0.4 * w) * (w0 + (this.gTurbo - w0) * t)
        + (Math.sin(TAU * this.pMotor + 0.2 * w2) + 0.3 * Math.sin(2 * TAU * this.pMotor)) * (m0 + (this.gMotor - m0) * t)
        + Math.sin(TAU * this.pGear + 0.35 * w2) * (g0 + (this.gGear - g0) * t)
        + this.sigh.run(w) * (q0 + (this.gSigh - q0) * t))

      const wg = wind0 + (this.gWind - wind0) * t
      this.windL.run(w); this.windR.run(w2)
      const wl = (0.75 * this.windL.low + 0.03 * w) * wg, wr = (0.75 * this.windR.low + 0.03 * w2) * wg

      const ty = (this.front.run(t, w) + this.rear.run(t, w2)) * mix.tyres * TYRES

      // ---- ground
      const kl = kl0 + (this.kerbL - kl0) * t, kr = kr0 + (this.kerbR - kr0) * t
      let kerb = 0
      if (kl + kr > 1e-4) {
        this.kerbPhase += kerbStep
        if (this.kerbPhase >= 1) { this.kerbPhase -= 1; this.kerbHit = 0.8 + 0.4 * Math.abs(w2) }
        const ph = this.kerbPhase, up = Math.min(1, ph * 18)
        const thump = this.kerbBand.run(up * Math.exp(-ph * 9) * this.kerbHit * (0.7 + 0.9 * w))
        const clack = this.kerbClack.run(up * Math.exp(-ph * 13) * this.kerbHit * w)
        kerb = (thump * 0.62 + this.kerbBand.low * 0.16 + clack * 0.95) * mix.kerb
      }
      const vl = vl0 + (this.vergeL - vl0) * t, vr = vr0 + (this.vergeR - vr0) * t
      let verge = 0
      if (vl + vr > 1e-4) {
        if (--this.lumpIn <= 0) { this.lumpIn = (sr / (14 + v)) * (0.5 + Math.abs(w2)); this.lumpTo = 0.2 + 0.8 * Math.abs(w) }
        this.lump += (this.lumpTo - this.lump) * lumpRate
        if (this.noise() * 0.5 + 0.5 < stones) this.stone = 0.3 + 0.7 * Math.abs(w)
        this.stone *= stoneFall
        const b = this.vergeBand.run(w2)
        verge = ((this.vergeBand.low * 0.95 + b * 0.45 + w * 0.05) * this.lump + this.stoneBand.run(w * this.stone) * 0.28) * mix.verge
      }

      let thud = 0
      if (hitHere) {
        const a = this.hitAge, h = this.hitAmp
        this.hitAge += 1 / sr
        this.hitPhase += (TAU * (52 + 105 * Math.exp(-a * 24))) / sr
        const up = Math.min(1, a / 0.002)
        this.hitBand.run(w * Math.exp(-a * (22 - 10 * h)))
        // A hard one also breaks something.
        const crack = h > 0.45 ? this.crackBand.run(w2 * Math.exp(-a * 26)) * (h - 0.45) * 1.5 : 0
        thud = up * h * (0.5 * Math.sin(this.hitPhase) * Math.exp(-a * (13 - 5 * h)) + this.hitBand.low * 1.05 + crack) * mix.hit
      }

      const cue = ((cues.live > 0 ? cues.run(cueRise, cueFade) : 0) + (coach.live ? coach.run(coachFade) : 0)) * CUE * mix.cue
      const mid = eng + whine + ty + thud + cue
      let l = mid + side + wl + kerb * (kl + 0.35 * kr) + verge * (vl + 0.35 * vr)
      let r = mid - side + wr + kerb * (kr + 0.35 * kl) + verge * (vr + 0.35 * vl)

      // DC blocker, about 15 Hz
      const dl = l - this.dcXL + 0.998 * this.dcL, dr = r - this.dcXR + 0.998 * this.dcR
      this.dcXL = l; this.dcXR = r; this.dcL = dl; this.dcR = dr
      l = dl; r = dr

      // Limiter. The delay line lets the gain come down before the peak arrives.
      const at = this.at
      const peak = Math.max(Math.abs(l), Math.abs(r))
      const oL = this.bufL[at], oR = this.bufR[at]
      this.bufL[at] = l; this.bufR[at] = r
      this.need[at] = peak > CEILING ? CEILING / peak : 1
      this.at = at + 1 === this.look ? 0 : at + 1
      if (this.need[at] < this.lowNeed) this.lowNeed = this.need[at]
      let low = 1
      if (this.lowNeed < 1) { for (let j = 0; j < this.look; j++) if (this.need[j] < low) low = this.need[j]; this.lowNeed = low }
      this.gain += low < this.gain ? (low - this.gain) * attack : (low - this.gain) * release
      L[i] = clamp(oL * this.gain, -0.98, 0.98)
      R[i] = clamp(oR * this.gain, -0.98, 0.98)
    }
    // Numbers too small to hear are slow to compute on some machines.
    this.kerbBand.rest(); this.kerbClack.rest(); this.vergeBand.rest(); this.stoneBand.rest(); this.hitBand.rest(); this.crackBand.rest()
  }
}

const CEILING = 0.85
/** Working levels of the main parts, set by measurement so that a full-throttle engine leaves room for everything above it. */
const ENGINE = 0.5
const TYRES = 0.5
const CUE = 0.3
/** Share of the way to a target covered in dt, for a time constant tau. */
function rate(dt, tau) { return 1 - Math.exp(-dt / tau) }

const NAMES = ['rpm', 'load', 'brake', 'speed', 'slipF', 'slipR', 'kerbL', 'kerbR', 'vergeL', 'vergeR', 'shift', 'hit', 'hitAmp']

if (typeof registerProcessor === 'function') {
  registerProcessor('drive-synth', class extends AudioWorkletProcessor {
    static get parameterDescriptors() { return NAMES.map((name) => ({ name, defaultValue: name === 'rpm' ? 4500 : 0, automationRate: 'k-rate' })) }
    constructor() {
      super()
      this.synth = new CarSynth(sampleRate)
      this.p = {}
      this.on = true
      this.port.onmessage = (e) => { const d = e.data; if (d === 'stop') this.on = false; else if (typeof d === 'string') this.synth.cue(d); else this.synth.cue(d.cue, currentTime - d.at) }
    }
    process(_in, outputs, params) {
      const out = outputs[0]
      for (let i = 0; i < NAMES.length; i++) this.p[NAMES[i]] = params[NAMES[i]][0]
      this.synth.render(this.p, out[0], out[1] || out[0])
      return this.on
    }
  })
}
