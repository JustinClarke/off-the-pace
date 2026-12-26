// From thumb to steering request. Pure maths, no state beyond what the caller holds.
//
// WHAT THIS ASSUMES OF THE PHYSICS: Controls.steer is a share of a FIXED maximum front wheel angle (CAR.maxAngle), straight
// line, the same at every speed. All speed shaping happens here. If the physics also cut the angle with speed, it would be cut twice.
//
// Why cut it: the angle a car can use is L * a / v^2 (geometry) plus the tyre's slip angle at its peak. That is most of the lock in a
// hairpin and a quarter of it at 300 km/h. Without the cut, a quarter of the thumb's travel would hold all the useful steering.
// Full stick asks for a little MORE than the front tyres can use at any speed, so the limit can be found, heard and felt.

// The numbers are fitted to physics/spec.ts by sweeping the wheel at fixed speeds: the front tyres peak at steer 0.71 at 20 m/s, 0.40 at 40,
// 0.33 at 60, 0.31 at 80. __tests__/lock.test.ts repeats that check, so a change to the car that breaks the feel shows up.
export const CAR = {
  /** Front wheel angle at steer = 1, radians. Must equal the physics' `lock`. */
  maxAngle: 0.35,
  wheelbase: 3.6,
  /** Sideways grip, m/s2: tyres alone, then what downforce adds per (m/s)^2. */
  grip0: 16.4,
  gripV2: 0.0048,
  /** Front slip angle at the grip peak less the rear's at that moment. */
  peakSlip: 0.083,
  /** How far past the peak full stick goes. */
  over: 1.2,
}

/** Share of full lock that full stick asks for at this speed. */
export function lockFor(speed: number, sensitivity = 1): number {
  const v = Math.max(1, Math.abs(speed))
  const angle = (CAR.wheelbase * (CAR.grip0 + CAR.gripV2 * v * v)) / (v * v) + CAR.peakSlip
  const share = (angle * CAR.over * (0.75 + 0.25 * sensitivity)) / CAR.maxAngle
  return share > 1 ? 1 : share
}

/** Axial dead zone: only sideways travel counts, so pushing the stick forward in a corner changes nothing. Rescaled: no step at the edge. */
export function deadZone(x: number, inner: number, outer = 0.96): number {
  const m = Math.abs(x)
  if (!(m > inner)) return 0
  return Math.sign(x) * Math.min(1, (m - inner) / (outer - inner))
}

/** Gentle near the middle, always reaches 1. Slope at the centre is 1 - e. */
export function curve(x: number, sensitivity = 1): number {
  const e = Math.min(0.75, Math.max(0.1, 0.5 - 0.4 * (sensitivity - 1)))
  return (1 - e) * x + e * x * x * x
}

/** Trigger with dead zones at both ends. */
export function trigger(v: number, low = 0.04, high = 0.96): number {
  return v <= low ? 0 : v >= high ? 1 : (v - low) / (high - low)
}

/**
 * Move `from` towards `to` at a fixed speed: `out` per second away from centre, `back` per second towards it. Crossing the centre
 * spends the time left at the `out` speed, so the answer depends on elapsed time and not on how it was cut into frames.
 */
export function slew(from: number, to: number, dt: number, out: number, back: number): number {
  if (!(dt > 0)) return from
  if (from !== 0 && (from > 0 ? to < from : to > from)) {
    const stop = from > 0 ? Math.max(0, to) : Math.min(0, to)
    const need = Math.abs(from - stop) / back
    if (need >= dt) return from + Math.sign(stop - from) * back * dt
    from = stop
    dt -= need
  }
  const d = to - from
  return Math.abs(d) <= out * dt ? to : from + Math.sign(d) * out * dt
}

/** Share of the available lock per second. Stick: centre to full in 0.14 s at low speed, 0.2 s at 300 km/h; back in 0.08 s. */
export function stickRate(speed: number): number { return 1 / (0.14 + 0.06 * Math.min(1, Math.abs(speed) / 83)) }
export const STICK_BACK = 1 / 0.08
/** Keys: a tap has to be a small correction, so the climb is slower, and slower still at speed. */
export function keyRate(speed: number): number { return 1 / (0.2 + 0.17 * Math.min(1, Math.abs(speed) / 83)) }
/**
 * Letting go of a key straightens the wheels about as slowly as holding it turns them. That is what makes half a lock possible with a
 * key: tap, tap, tap holds a steady bend. Straightening faster than this makes every tap a lurch and the car saws down the road.
 */
export function keyBack(speed: number): number { return 1 / (0.25 + 0.2 * Math.min(1, Math.abs(speed) / 83)) }
/** The other key means now: a correction, or the second half of a chicane. */
export const KEY_ACROSS = 1 / 0.12

/** One frame of the steering, as a share of the lock there is at this speed. `stick` is after the dead zone and curve; `key` is -1, 0 or 1. */
export function steerBy(from: number, stick: number, key: number, byKeys: boolean, dt: number, speed: number, sensitivity: number): number {
  const want = Math.abs(key) > Math.abs(stick) ? key : stick
  if (!byKeys) return slew(from, want, dt, stickRate(speed) * sensitivity, STICK_BACK)
  return slew(from, want, dt, keyRate(speed) * sensitivity, key * from < 0 ? KEY_ACROSS : keyBack(speed))
}
