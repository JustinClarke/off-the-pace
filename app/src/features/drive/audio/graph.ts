// The synth node and what feeds it. Works on a live AudioContext and on an OfflineAudioContext, so the checks hear what the player hears.
import type { CarSim, Cue } from '../core/types'
import synth from './synth.js?raw'

export interface Graph {
  readonly out: GainNode
  update(car: Readonly<CarSim>, dt: number): void
  /** Plays at once. The caller makes sure the context is running: a stopped one would save it up and play it late. */
  cue(c: Cue): void
  /** Engine to idle and the rest silent, so nothing is left ringing after a pause. */
  hush(): void
  dispose(): void
}

/** The coach's sounds carry the time they were asked for: a late one is dropped, never played. */
export const isCoach = (c: Cue) => c.startsWith('coach-')

const loaded = new WeakMap<BaseAudioContext, Promise<void>>()

/** From a Blob: the file is plain text in the bundle, so no build step can rename what the worklet needs. */
function load(ctx: BaseAudioContext): Promise<void> {
  let p = loaded.get(ctx)
  if (!p) {
    const url = URL.createObjectURL(new Blob([synth], { type: 'text/javascript' }))
    p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))
    loaded.set(ctx, p)
  }
  return p
}

/** m/s that makes the loudest thud. */
const HARD_HIT = 14
/** Two thuds closer than this are one scrape, unless the second is clearly harder. */
const HIT_GAP_S = 0.16

export async function buildGraph(ctx: BaseAudioContext): Promise<Graph> {
  await load(ctx)
  const node = new AudioWorkletNode(ctx, 'drive-synth', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] })
  const out = ctx.createGain()
  node.connect(out)
  const p = node.parameters
  const get = (n: string) => p.get(n)!
  const rpm = get('rpm'), load_ = get('load'), brake = get('brake'), speed = get('speed'), slipF = get('slipF'), slipR = get('slipR')
  const kerbL = get('kerbL'), kerbR = get('kerbR'), vergeL = get('vergeL'), vergeR = get('vergeR')
  const shift = get('shift'), hit = get('hit'), hitAmp = get('hitAmp')
  const put = (a: AudioParam, v: number) => { if (Number.isFinite(v) && a.value !== v) a.value = v }

  let gear = 0
  let shifts = 0
  let hits = 0
  let sinceHit = 9
  let lastAmp = 0
  let vWas = NaN
  let latWas = 0
  let xWas = 0
  let zWas = 0

  return {
    out,
    update(car, dt) {
      put(rpm, car.rpm)
      put(load_, car.throttle)
      put(brake, car.brake)
      put(speed, car.v)
      put(slipF, car.slipFront)
      put(slipR, car.slipRear)
      const w = car.wheels
      put(kerbL, (w[0] === 'kerb' ? 0.55 : 0) + (w[2] === 'kerb' ? 0.45 : 0))
      put(kerbR, (w[1] === 'kerb' ? 0.55 : 0) + (w[3] === 'kerb' ? 0.45 : 0))
      put(vergeL, (w[0] === 'verge' ? 0.55 : 0) + (w[2] === 'verge' ? 0.45 : 0))
      put(vergeR, (w[1] === 'verge' ? 0.55 : 0) + (w[3] === 'verge' ? 0.45 : 0))

      const jumped = Math.hypot(car.x - xWas, car.z - zWas) > Math.abs(car.v) * dt + 4
      // The sign of the change says up or down. Being put back on the track is not a gear change.
      if (car.gear !== gear) {
        if (gear > 0 && car.gear > 0 && !jumped) {
          shifts = car.gear > gear ? Math.abs(shifts) + 1 : -(Math.abs(shifts) + 1)
          put(shift, shifts)
        }
        gear = car.gear
      }

      // car.hit lasts one physics step and a screen frame spans several, so a knock can be missed: a sudden change of speed that
      // no brake could make counts too.
      sinceHit += dt
      let blow = car.hit
      if (!jumped && dt > 0 && Number.isFinite(vWas)) {
        const jerk = Math.hypot(car.v - vWas, car.vLat - latWas)
        if (jerk > 1.5 && jerk / dt > 130) blow = Math.max(blow, jerk)
      }
      const amp = Math.min(1, Math.sqrt(Math.max(0, blow - 0.4) / HARD_HIT))
      if (amp > 0.08 && (sinceHit > HIT_GAP_S || amp > lastAmp * 1.5)) {
        put(hitAmp, amp)
        put(hit, ++hits)
        lastAmp = amp
        sinceHit = 0
      }
      vWas = car.v; latWas = car.vLat; xWas = car.x; zWas = car.z
    },
    cue(c) { node.port.postMessage(isCoach(c) ? { cue: c, at: ctx.currentTime } : c) },
    hush() {
      node.port.postMessage('hush')
      for (const a of [load_, brake, speed, slipF, slipR, kerbL, kerbR, vergeL, vergeR]) put(a, 0)
      // Ticking over, for the count that follows a pause.
      put(rpm, 4500)
      vWas = NaN
    },
    dispose() {
      node.port.postMessage('stop')
      node.port.close()
      node.disconnect()
      out.disconnect()
    },
  }
}
