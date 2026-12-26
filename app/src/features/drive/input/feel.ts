// What the pad's two motors say about the car. Pure: car in, two strengths out. The strong motor is a slow thud, the weak one a fast buzz,
// and rumble.ts can change them about 16 times a second, so messages differ by motor and by beat, never by strength alone.
//
//   front tyres sliding   weak, steady       a fine buzz that grows as the car stops answering the stick: turn less
//   rear tyres sliding    strong, steady     a deep hum: ease off the throttle, catch it
//   locked wheels         both, 3.5 beats/s    a hard stutter: ease off the brake
//   kerb                  weak, 4 beats/s    a rattle
//   grass                 strong, 2 beats/s    slow lumps
//   wall                  both, fading       the caller's `jolt`
//   brake now             weak, one tap      from the coach, only while the car itself has nothing to say (tapBrake)
import { clamp, smoothstep } from '../../replay/onboard/math'
import type { CarSim } from '../core/types'

export interface Motors { strong: number; weak: number }

/** The quiet part must outlast two sends (rumble.ts keeps peaks between them), or the beat blurs into a hum. */
const beat = (t: number, perS: number, on: number) => ((t * perS) % 1 < on ? 1 : 0.15)

/** `jolt`: the last wall hit in m/s, faded by the caller. `t`: seconds, any running clock. Refills `out`. */
export function feelOf(c: Readonly<CarSim>, jolt: number, t: number, out: Motors): Motors {
  const speed = clamp(Math.abs(c.v) / 60, 0, 1)
  const moving = smoothstep(4, 9, Math.abs(c.v))
  let kerb = 0
  let grass = 0
  for (let i = 0; i < 4; i++) {
    if (c.wheels[i] === 'kerb') kerb++
    else if (c.wheels[i] === 'verge') grass++
  }
  // The steering aid holds the front tyres at about 1.1, so the whole message has to fit just around the peak.
  const front = smoothstep(0.94, 1.15, c.slipFront) * moving
  const rear = smoothstep(1, 1.6, c.slipRear) * moving
  const lock = c.brake > 0.1 ? smoothstep(1.3, 2.5, Math.max(c.slipFront, c.slipRear)) * moving : 0
  const thump = clamp(jolt / 12, 0, 1)
  let strong = Math.max(rear * 0.55, grass * 0.13 * speed * beat(t, 2, 0.5))
  let weak = Math.max(front * 0.35, kerb * 0.22 * speed * beat(t, 4, 0.4))
  if (lock > 0) {
    const b = 0.8 * lock * beat(t, 3.5, 0.4)
    strong = b
    weak = b
  }
  out.strong = clamp(strong + thump, 0, 1)
  out.weak = clamp(weak + thump, 0, 1)
  return out
}

/** One light tap. rumble.ts carries it to its next send and then stops the motor, so it lasts about 80 ms: just long enough for a small motor to
    spin up, and over before the shortest beat above would come round again. */
export const TAP_S = 0.055
const TAP = 0.4

/** Adds the coach's "brake now" to what feelOf() said. `since`: seconds since that call. Anything the car is saying wins: a tap on top of a kerb or a
    slide would only blur it. Call every frame; it does nothing once the tap is over. */
export function tapBrake(m: Motors, since: number): Motors {
  if (since >= 0 && since < TAP_S && m.strong < 0.05 && m.weak < 0.05) m.weak = TAP
  return m
}
