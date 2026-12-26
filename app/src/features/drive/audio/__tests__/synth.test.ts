// The synth is plain text to the app; here it is run directly, block by block, as the browser would.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

interface P { rpm: number; load: number; brake: number; speed: number; slipF: number; slipR: number; kerbL: number; kerbR: number; vergeL: number; vergeR: number; shift: number; hit: number; hitAmp: number }
interface Synth { render(p: P, l: Float32Array, r: Float32Array): void; cue(name: string, late?: number): void; mix: Record<string, number> }
const code = readFileSync(resolve(__dirname, '../synth.js'), 'utf8')
const CarSynth = new Function(`${code}\nreturn CarSynth`)() as new (sr: number) => Synth
const REST: P = { rpm: 11000, load: 1, brake: 0, speed: 60, slipF: 0, slipR: 0, kerbL: 0, kerbR: 0, vergeL: 0, vergeR: 0, shift: 0, hit: 0, hitAmp: 0 }

/** cues: [seconds, name]. solo: only this part of the mix. */
function render(secs: number, at: (t: number) => Partial<P>, sr = 48000, cues: [number, string][] = [], solo?: string) {
  const s = new CarSynth(sr), n = Math.floor((secs * sr) / 128) * 128
  const l = new Float32Array(n), r = new Float32Array(n)
  const step = 1 / 60
  const due = [...cues]
  if (solo) for (const k of Object.keys(s.mix)) if (k !== solo) s.mix[k] = 0
  for (let i = 0; i < n; i += 128) {
    while (due.length && i / sr >= due[0][0]) s.cue(due.shift()![1])
    s.render({ ...REST, ...at(Math.floor(i / sr / step) * step) }, l.subarray(i, i + 128), r.subarray(i, i + 128))
  }
  return { l, r }
}
const rms = (a: Float32Array, from = 0.3, sr = 48000) => { let s = 0; const k = Math.floor(from * sr); for (let i = k; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / (a.length - k)) }
const db = (x: number) => 20 * Math.log10(x)
/** Energy at one frequency (Goertzel, 50 ms windows). */
function tone(a: Float32Array, hz: number, sr = 48000) {
  let sum = 0, m = 0
  for (let o = 14400; o + 2400 <= a.length; o += 2400, m++) {
    let re = 0, im = 0
    for (let i = 0; i < 2400; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 2400), p = (2 * Math.PI * hz * i) / sr; re += a[o + i] * w * Math.cos(p); im += a[o + i] * w * Math.sin(p) }
    sum += re * re + im * im
  }
  return Math.sqrt(sum / m) / 600
}

describe('synth', () => {
  it('fires unevenly: strong 1.5 and 3rd orders, 12th missing', () => {
    const { l } = render(1.5, () => ({ rpm: 9000, speed: 0 }))
    const crank = 150
    expect(tone(l, crank * 3)).toBeGreaterThan(4 * tone(l, crank * 2))
    expect(tone(l, crank * 1.5)).toBeGreaterThan(2 * tone(l, crank * 1))
  })
  it('is louder and brighter on the throttle', () => {
    const on = render(1.2, () => ({ speed: 0 })).l, off = render(1.2, () => ({ speed: 0, load: 0 })).l
    expect(db(rms(on) / rms(off))).toBeGreaterThan(6)
    const bright = (a: Float32Array) => tone(a, 11000 / 60 * 13.5) / tone(a, 11000 / 60 * 3)
    expect(bright(on)).toBeGreaterThan(1.8 * bright(off))
  })
  it('tyres: silent while gripping, rising well before the peak, plain at it, louder beyond', () => {
    const engine = rms(render(1.2, () => ({}), 48000, [], 'engine').l)
    const at = [0.45, 0.7, 0.85, 1, 1.5, 2.2].map((slipF) => db(rms(render(1.2, () => ({ slipF }), 48000, [], 'tyres').l) / engine + 1e-9))
    expect(at[0]).toBeLessThan(-60)
    expect(at[1]).toBeGreaterThan(-32)
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1] + 1.5)
    expect(at[3]).toBeGreaterThan(-14)
    expect(rms(render(1, () => ({ slipF: 2, slipR: 2, speed: 0.5, load: 0, rpm: 4500 })).l)).toBeLessThan(0.1)
  })
  it.each([44100, 48000, 96000])('never clips or breaks at %i Hz, with everything at once', (sr) => {
    const { l, r } = render(1, (t) => ({ slipF: 3, slipR: 3, speed: 95, kerbL: 1, kerbR: 1, vergeL: 1, vergeR: 1, shift: Math.floor(t * 8), hit: Math.floor(t * 6), hitAmp: 1, rpm: 4500 + 8000 * ((t * 3) % 1) }), sr)
    let peak = 0
    for (let i = 0; i < l.length; i++) { expect(Number.isFinite(l[i] + r[i])).toBe(true); peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i])) }
    expect(peak).toBeLessThan(0.98)
  })
  it('front slide, rear slide and lock-up sound different', () => {
    const at = (q: Partial<P>) => { const a = render(1.2, () => q, 48000, [], 'tyres').l; return [600, 1300, 2700].map((f) => tone(a, f * 0.95) + tone(a, f) + tone(a, f * 1.05)) }
    const front = at({ slipF: 1.5 }), rear = at({ slipR: 1.5 }), locked = at({ slipF: 8, brake: 1, load: 0 })
    expect(front[1]).toBeGreaterThan(2 * front[0])
    expect(rear[0]).toBeGreaterThan(2 * rear[1])
    expect(locked[2] / locked[1]).toBeGreaterThan(2 * (front[2] / front[1]))
  })
  it('kerbs knock faster the faster you go', () => {
    const knocks = (speed: number) => {
      const { l } = render(1.5, () => ({ speed, kerbL: 1, load: 0 }), 48000, [], 'kerb')
      let e = 0, n = 0, up = false
      for (let i = 14400; i < l.length; i++) { e += (Math.abs(l[i]) - e) * 0.004; const hi = e > 0.02; if (e < 0.008) up = false; if (hi && !up) { n++; up = true } }
      return n / 1.2
    }
    const slow = knocks(15), fast = knocks(30)
    expect(slow).toBeGreaterThan(7); expect(slow).toBeLessThan(13)
    expect(fast / slow).toBeGreaterThan(1.6); expect(fast / slow).toBeLessThan(2.4)
  })
  it('puts kerbs and verges on their own side', () => {
    for (const k of ['kerb', 'verge']) {
      const { l, r } = render(1, () => ({ load: 0, rpm: 4500, speed: 40, [`${k}L`]: 1 }))
      expect(rms(l)).toBeGreaterThan(1.4 * rms(r))
    }
  })
  it('controls jumping at 60 Hz make no clicks', () => {
    const still = render(1.5, () => ({}))
    const jumpy = render(1.5, (t) => { const k = Math.round(t * 60) % 2; return { rpm: 11000 + 400 * k, load: 1 - 0.3 * k, speed: 60 + 3 * k } })
    const worst = (a: Float32Array) => { let m = 0; for (let i = 14400; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - 3 * a[i - 1] + 3 * a[i - 2] - a[i - 3])); return m }
    expect(worst(jumpy.l)).toBeLessThan(1.4 * worst(still.l))
  })
})

const CUES = ['count', 'go', 'void', 'sector-faster', 'sector-slower', 'lap-best', 'lap-faster', 'lap-slower']
const loud = (a: Float32Array) => { let m = 0; for (const x of a) m = Math.max(m, Math.abs(x)); return m }
describe('cues', () => {
  it.each(CUES)('%s: finite, never clips over full revs, stands out, ends in silence', (c) => {
    const { l, r } = render(1.5, () => ({}), 48000, [[0.5, c]])
    for (let i = 0; i < l.length; i++) if (!Number.isFinite(l[i] + r[i])) throw new Error(`not a number at ${i}`)
    expect(Math.max(loud(l), loud(r))).toBeLessThan(0.86)
    const alone = render(5, () => ({}), 48000, [[0.5, c]], 'cue').l
    expect(loud(alone.subarray(24400, 40000))).toBeGreaterThan(0.12)
    expect(loud(alone.subarray(4.6 * 48000))).toBeLessThan(1e-4)
  })
  it('are all different', () => {
    const all = CUES.map((c) => render(1, () => ({}), 48000, [[0.3, c]], 'cue').l)
    for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) {
      let ab = 0, aa = 0, bb = 0
      for (let k = 0; k < all[i].length; k++) { ab += all[i][k] * all[j][k]; aa += all[i][k] ** 2; bb += all[j][k] ** 2 }
      expect(Math.abs(ab) / Math.sqrt(aa * bb)).toBeLessThan(0.75)
    }
  })
  it('a lap wins over a sector at the line, in either order', () => {
    const best = render(3, () => ({}), 48000, [[0.5, 'lap-best']], 'cue').l
    const after = render(3, () => ({}), 48000, [[0.5, 'lap-best'], [0.52, 'sector-slower']], 'cue').l
    expect(after).toEqual(best)
    const before = render(3, () => ({}), 48000, [[0.5, 'sector-slower'], [0.5, 'lap-best']], 'cue').l
    expect(loud(before)).toBeLessThan(1.1 * loud(best))
    expect(rms(before, 1)).toBeGreaterThan(0.8 * rms(best, 1))
  })
  it('hush stops them, and one asked for straight after still plays; unknown names do nothing', () => {
    expect(loud(render(1.5, () => ({}), 48000, [[0.5, 'lap-best'], [0.6, 'hush']], 'cue').l.subarray(0.8 * 48000))).toBeLessThan(1e-4)
    expect(loud(render(1.5, () => ({}), 48000, [[0.5, 'lap-best'], [0.6, 'hush'], [0.605, 'go']], 'cue').l.subarray(0.65 * 48000))).toBeGreaterThan(0.1)
    expect(loud(render(1, () => ({}), 48000, [[0.5, 'nothing']], 'cue').l)).toBe(0)
  })
  it('fifty at once neither clip nor break', () => {
    const { l } = render(2, () => ({}), 48000, Array.from({ length: 50 }, (_, i) => [0.5 + i * 0.004, CUES[i % 8]] as [number, string]))
    expect(loud(l)).toBeLessThan(0.86)
  })
})

const COACH = ['coach-ready', 'coach-brake', 'coach-power']
describe('coach cues', () => {
  const alone = (cues: [number, string][], secs = 1) => render(secs, () => ({}), 48000, cues, 'cue').l
  /** Samples from the call to a tenth of the cue's own peak. */
  const onset = (a: Float32Array, from: number) => { const p = loud(a) * 0.1; for (let i = from; i < a.length; i++) if (Math.abs(a[i]) > p) return i - from; return Infinity }

  it.each(COACH)('%s: heard at once, short, softer than a lap cue, and leaves the engine alone', (c) => {
    const a = alone([[0.5, c]])
    // 24064 = the first block at or after 0.5 s.
    expect(onset(a, 24064)).toBeLessThan(0.006 * 48000)
    expect(loud(a)).toBeGreaterThan(0.08)
    expect(loud(a)).toBeLessThan(0.75 * loud(alone([[0.5, 'lap-faster']])))
    expect(loud(a.subarray(0.8 * 48000))).toBeLessThan(1e-4)
    const engine = render(1, () => ({}), 48000, [], 'engine').l
    expect(render(1, () => ({}), 48000, [[0.5, c]], 'engine').l).toEqual(engine)
    const { l, r } = render(1, () => ({}), 48000, [[0.5, c]])
    expect(Math.max(loud(l), loud(r))).toBeLessThan(0.86)
  })
  it('are unlike one another and every other cue', () => {
    const all = [...COACH, ...CUES].map((c) => alone([[0.3, c]]))
    for (let i = 0; i < COACH.length; i++) for (let j = 0; j < all.length; j++) if (j !== i) {
      let ab = 0, aa = 0, bb = 0
      for (let k = 0; k < all[i].length; k++) { ab += all[i][k] * all[j][k]; aa += all[i][k] ** 2; bb += all[j][k] ** 2 }
      expect(Math.abs(ab) / Math.sqrt(aa * bb)).toBeLessThan(0.5)
    }
  })
  it('brake sinks and power climbs', () => {
    const pitch = (a: Float32Array, from: number, to: number) => { let n = 0; for (let i = from; i < to; i++) if (a[i - 1] < 0 && a[i] >= 0) n++; return n / ((to - from) / 48000) }
    const b = alone([[0.5, 'coach-brake']]), p = alone([[0.5, 'coach-power']])
    expect(pitch(b, 24300, 25200)).toBeGreaterThan(1.2 * pitch(b, 26600, 27600))
    expect(pitch(p, 27500, 28900)).toBeGreaterThan(1.4 * pitch(p, 24400, 25800))
  })
  it('never wait: a new one starts straight away over the last, a late one is dropped', () => {
    const a = alone([[0.5, 'coach-ready'], [0.505, 'coach-brake']])
    expect(loud(a.subarray(0.51 * 48000, 0.53 * 48000))).toBeGreaterThan(0.8 * loud(alone([[0.5, 'coach-brake']])))
    const s = new CarSynth(48000), l = new Float32Array(128), r = new Float32Array(128)
    for (const k of Object.keys(s.mix)) if (k !== 'cue') s.mix[k] = 0
    const say = (late: number) => { s.cue('coach-brake', late); let m = 0; for (let i = 0; i < 20; i++) { s.render(REST, l, r); m = Math.max(m, loud(l)) } return m }
    expect(say(0.2)).toBe(0)
    expect(say(0.02)).toBeGreaterThan(0.1)
  })
  it('give way to a lap, in either order; braking is still called over a sector', () => {
    const lap = alone([[0.5, 'lap-best']], 2)
    for (const c of COACH) expect(alone([[0.5, 'lap-best'], [0.7, c]], 2)).toEqual(lap)
    const cut = alone([[0.49, 'coach-brake'], [0.5, 'lap-best']], 2)
    let apart = 0
    for (let i = 0.54 * 48000; i < cut.length; i++) apart = Math.max(apart, Math.abs(cut[i] - lap[i]))
    expect(apart).toBeLessThan(1e-3)
    const sector = alone([[0.5, 'sector-faster']])
    expect(alone([[0.5, 'sector-faster'], [0.55, 'coach-ready']])).toEqual(sector)
    expect(alone([[0.5, 'sector-faster'], [0.55, 'coach-brake']])).not.toEqual(sector)
  })
  it('hush stops them', () => {
    expect(loud(alone([[0.5, 'coach-power'], [0.52, 'hush']]).subarray(0.57 * 48000))).toBeLessThan(1e-4)
  })
})
