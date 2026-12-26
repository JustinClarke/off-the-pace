// Every number that shapes how the car feels. One generic modern car, fitted to telemetry of the 2023 Suzuka race:
// power and drag from full-throttle samples of the whole field, grip and braking from the fastest race lap.
// SI units. "Peak" always means the slip at which a tyre gives its most grip.

export const SPEC = {
  // ---- body
  /** Car, driver and about 30 kg of fuel: the last third of a race. */
  mass: 830,
  /** Yaw inertia, kg m2. Higher = lazier to turn in, slower to spin. */
  inertia: 1250,
  /** Resistance of air, tyres and body to turning, N m per rad/s: at rest, and per m/s of speed. Higher = steadier at speed. */
  yawDragBase: 120,
  yawDragSpeed: 40,
  /** Centre of mass to front and rear axle. */
  toFront: 1.95,
  toRear: 1.65,
  trackWidth: 1.6,
  comHeight: 0.3,
  /** Share of sideways load transfer taken by the front axle. Higher = more understeer. */
  rollFront: 0.54,
  /** How quickly the springs let load move between wheels, seconds. */
  loadLag: 0.05,
  /** Body outline from the centre of mass, for walls. */
  nose: 2.9,
  tail: 2.4,
  halfWidth: 0.95,

  // ---- tyres
  wheelRadius: 0.36,
  /** Peak friction of a front and a rear tyre at refLoad. The balance of the car: more rear = safer. */
  gripFront: 1.88,
  gripRear: 1.96,
  refLoad: 2000,
  /** Friction falls as load^-loadSense. */
  loadSense: 0.07,
  /** Slip angle at the peak, radians. Smaller = sharper but snappier. */
  peakFront: 0.125,
  peakRear: 0.095,
  /** Lengthwise slip ratio at the peak. */
  peakSlip: 0.1,
  /** Shape past the peak, 1 to 2: a sliding tyre keeps sin(shape * 90 deg) of its grip. Higher = lets go harder. */
  shape: 1.36,
  /** Below this speed (m/s) slip is measured against it, so a parked car does not shiver. */
  slipFloor: 5,
  wheelInertiaFront: 1.4,
  /** Includes the turning parts of the drivetrain. */
  wheelInertiaRear: 3,
  rolling: 0.016,

  // ---- air (force = 0.5 * rho * area * v^2)
  rho: 1.2,
  dragArea: 1.42,
  downArea: 5,
  /** Share of downforce on the front axle. Lower = calmer at speed, more understeer. */
  downFront: 0.43,
  /** What an open flap takes off: 22% of the drag, some downforce. */
  drsDrag: 0.22,
  drsDown: 0.1,
  drsOpenS: 0.2,
  drsCloseS: 0.08,

  // ---- engine and gears
  /** At the wheels, watts. Average over a race lap, so battery use is spread evenly. */
  power: 585e3,
  /** Engine rpm per m/s of road speed, gears 1 to 8. */
  gears: [452, 345, 267, 222, 186, 161.7, 142.6, 127.9],
  idle: 4500,
  limiter: 12400,
  shiftUpAt: 11600,
  /** Automatic box changes down when the lower gear would turn at less than this. */
  shiftDownTo: 10500,
  shiftCutS: 0.03,
  /** Drag of the closed engine and its generator on the rear axle at 10,000 rpm, newtons. */
  engineBrake: 2100,
  reverseSpeed: 9,
  reverseForce: 4500,
  /** Seconds of brake held at standstill before reverse goes in. */
  reverseDelay: 0.35,

  // ---- brakes
  /** Total brake force at full pedal, newtons. */
  brakeForce: 34000,
  /** Front share. Lower = rear locks first and the car swaps ends. */
  brakeFront: 0.57,

  // ---- steering
  /** Front wheel angle at full stick, radians. */
  lock: 0.35,
  /** Fastest the front wheels can turn, rad/s. */
  steerRate: 2.6,

  // ---- driving aids
  /** Share of the grip left over from cornering that each traction setting lets the engine use, and the least it always gets. */
  tractionHigh: { use: 0.84, floor: 0.12 },
  tractionLow: { use: 1.0, floor: 0.4 },
  /** Same for the brakes. */
  absUse: 0.95,
  absFloor: 0.25,
  /** Stability: the front tyres are not steered past this many times their peak slip. */
  steerLimit: 1.12,
  /** Stability: damping of turning the driver did not ask for, per second, once the rear tyres near their peak. */
  yawDamp: 7,
  /**
   * Stability: turning beyond jabRoom times what the tyres could hold in a steady corner is damped at jabDamp per second.
   * Calms a jab of the stick at speed. Lower room or higher damping = calmer; keep the damping under 150.
   */
  jabRoom: 1,
  jabDamp: 120,
  /** Stability: share of a rear slide that is countersteered. */
  counterSteer: 0.5,
  /**
   * Brake help. easy: for someone who never brakes: share of the road each side the line it plans for uses, share of the grip it
   * spends in bends, and on braking. Lower = slower and safer. hard: the same for someone who brakes for themselves, on the widest
   * line: it steps in only past what the car can do.
   */
  help: {
    easyRoad: 0.25,
    easyGrip: 0.8,
    /** The same in the fastest bends, where a slip costs most. */
    easyFast: 0.72,
    easyBrake: 0.9,
    hardGrip: 1.1,
    hardBrake: 1.05,
    /**
     * Where a player starts between the two after every reset, 0 = easy, 1 = hard, until they first brake or fail to. At 0.15 the help
     * never comes before the coach's call at the first corner, but it can still beat a slow foot to it. 0.6 would give the foot time as
     * well, and takes up to half a second off the first lap after a restart (Suzuka), so it is not for times already saved.
     */
    fresh: 0.15,
    /** Seconds from nothing to full brakes, and back. */
    onS: 0.12,
    offS: 0.1,
    /** Below this speed, m/s, it leaves the car alone. */
    from: 8,
  },

  /**
   * Steering help. lookS: how far ahead it looks. keep: share of the player's own distance from the line it leaves alone (1 = only ever the
   * shape of the road, 0 = always this line). margin: metres it keeps between the car and the edge. share: how much of what is missing it
   * adds; most: and at the very most, as a share of all the steering there is at this speed. idle: how much of that when the wheel is
   * straight. past: metres inside the line at which it stops leaning
   * further in. against: turned this far the other way, it is gone. grip, peak: shares of the tyres' grip and of the front slip peak it may use.
   */
  lean: { from: 12, lookS: 0.45, past: 2, keep: 0.6, margin: 0.9, share: 0.9, most: 0.3, idle: 0.8, against: 0.06, grip: 0.92, peak: 0.85, easeS: 0.05, backS: 0.6 },

  // ---- surfaces
  kerbGrip: 0.93,
  vergeGrip: 0.58,
  /** Drag on the verge as a share of the load on the wheel. */
  vergeDrag: 0.26,
  /** Share of that drag at walking pace, and the speed (m/s) from which it is all there: a stopped car can get off the grass. */
  vergeCrawl: 0.35,
  vergeFull: 15,
  /** Width of a full kerb, as drawn. */
  kerbWidth: 1.35,
  /** Kerb shake: share of wheel load, and body movement in metres. */
  kerbShake: 0.1,
  kerbLift: 0.007,

  // ---- walls
  wallBounce: 0.12,
  wallFriction: 0.2,
  /** Stability: nose on a wall and no speed: the wheel swings the car round at this rate, rad/s, while the throttle is down. */
  wallSwing: 1.1,
}

export type CarSpec = typeof SPEC
