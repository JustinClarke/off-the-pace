// Time trial contract. Every drive module builds against this file. Spec: _roadmap/_drive/SPEC.md. Owned by the lead.
//
// WORLD: the frame of replay/onboard/track.ts. X = east, Y = up, Z = south, metres, origin at TrackModel (ox, oy, oz).
// HEADING: yaw about +Y, + = turning LEFT. Forward = (sin yaw, 0, cos yaw). Right = (-cos yaw, 0, sin yaw).
// s = metres along the centreline, 0..length. lat = signed metres RIGHT of the centreline.
// CONTROLS: steer + = RIGHT, like the stick. Physics turns that into a yaw. This is the only place the sign flips.
// UNITS: metres, seconds, radians, m/s. km/h only on screen.
import type { TrackData } from '../../replay/core/types'
import type { TrackModel, TrackWidths } from '../../replay/onboard/track'

export const DRIVE_SCHEMA = 1
/** Physics runs at exactly this step, whatever the screen does. */
export const STEP = 1 / 240

/** data/drive/index.json */
export interface DriveIndex { schema: number; tracks: DriveIndexEntry[] }
export interface DriveIndexEntry {
  raceId: string
  season: number
  name: string
  circuit: string
  country: string
  lengthM: number
  /** SVG path, 0 0 100 100 viewBox, y down. */
  outline: string
  /** Were the road edges measured, or assumed? */
  widths: 'surveyed' | 'part-surveyed' | 'estimated'
  best: { driver: string; name: string; color: string; timeS: number }
}

/** data/drive/<raceId>/track.json */
export interface DriveTrackFile {
  schema: number
  raceId: string
  name: string
  circuit: string
  season: number
  /**
   * Same shape as the replay's, but `centerline` is the middle of the ROAD, not the racing line. Evenly spaced, starts at the
   * start/finish line, closed, in the race's own x, y, z frame. corners, sectorS and drsZones are s along THIS line.
   */
  track: TrackData
  /** Per centreline point. buildTrack(track, widths) makes the model. */
  widths: TrackWidths
  widthSource: DriveIndexEntry['widths']
  /** Real cars' line: metres right of the centreline, per centreline point. */
  racingLine: number[]
  ghosts: GhostInfo[]
}

/** One driver's fastest clean race lap. Sorted fastest first. */
export interface GhostInfo {
  driver: string
  name: string
  team: string
  color: string
  lap: number
  timeS: number
  sectors: [number, number, number] | null
  compound: string | null
}

/** data/drive/<raceId>/ghost/<CODE>.json. Sample i is i / hz seconds after crossing the line; the last sample is at or after timeS. */
export interface GhostFile extends GhostInfo {
  schema: number
  hz: number
  /** Metres along the drive centreline, strictly increasing: 0 at t = 0, lengthM at t = timeS. */
  s: number[]
  /** Metres right of the centreline. */
  lat: number[]
  /** m/s */
  v: number[]
  /** 0..1 */
  throttle: number[]
  brake: (0 | 1)[]
  gear: number[]
  drs: (0 | 1)[]
}

export interface LoadedTrack { file: DriveTrackFile; model: TrackModel }

// ---------------------------------------------------------------- input

/** What the driver asks for, after dead zones, curves and speed-sensitive steering, before any driving aid. */
export interface Controls {
  /** -1 full left .. +1 full right */
  steer: number
  /** 0..1 */
  throttle: number
  /** 0..1 */
  brake: number
  drs: boolean
  /** True for one poll only. */
  shiftUp: boolean
  shiftDown: boolean
}

/** again: try that corner again. Only ever sent while driving. */
export type Action = 'restart' | 'again' | 'recover' | 'camera' | 'pause' | 'confirm' | 'back' | 'up' | 'down' | 'left' | 'right'

export interface InputDevice { kind: 'pad' | 'keyboard'; label: string; family: 'playstation' | 'xbox' | 'other' }

export interface InputSource {
  /** Once per screen frame. Reuses one object. `speed` in m/s shapes steering lock. */
  poll(dt: number, speed: number): Controls
  /** Button presses since the last call; safe while paused. */
  takeActions(): Action[]
  device(): InputDevice
  onDevice(fn: (d: InputDevice) => void): () => void
  /** 0..1 each. Silent where the browser or pad cannot. */
  rumble(strong: number, weak: number): void
  configure(s: InputSettings): void
  /** The car was moved: DRS left on and gear changes still waiting were not meant for it. */
  forget(): void
  dispose(): void
}
export interface InputSettings { sensitivity: number; deadZone: number; rumble: number }

// ---------------------------------------------------------------- physics

export interface Assists { traction: 'off' | 'low' | 'high'; abs: boolean; stability: boolean; autoGears: boolean; /** Brakes for corners the car would not make. Absent = off. */ brakeHelp?: boolean; /** Leans the steering towards the racing line; the player can always overrule it. Absent = off. */ steerHelp?: boolean }
export const DEFAULT_ASSISTS: Assists = { traction: 'high', abs: true, stability: true, autoGears: true }

/** paving: beside a street circuit. It drives like road, but it is outside the track. */
export type Surface = 'road' | 'kerb' | 'verge' | 'paving'
export const outside = (w: Surface) => w === 'verge' || w === 'paving'

/** One mutable object, updated in place: copy what you need to keep. */
export interface CarSim {
  x: number; y: number; z: number
  yaw: number
  /** Body attitude for drawing: + pitch = nose up, + roll = leaning left. Includes the road's slope. */
  pitch: number; roll: number
  /** Forward and sideways (+ = right) speed in the car's own frame. */
  v: number; vLat: number
  yawRate: number
  /** Forward and sideways (+ = right) acceleration, m/s2. */
  ax: number; ay: number
  /** Front wheel angle, + = LEFT, as replay CarState.steer. */
  steer: number
  /** Wheel rotation angle, radians, growing. */
  spin: number
  gear: number
  rpm: number
  /** After the driving aids. */
  throttle: number; brake: number
  drsOpen: number
  drsAllowed: boolean
  s: number; lat: number
  /** How far past the grip peak each axle is: 0 = gripping, 1 = at the peak, > 1 sliding. */
  slipFront: number; slipRear: number
  /** FL FR RL RR */
  wheels: [Surface, Surface, Surface, Surface]
  /** Impact speed into a wall this step, m/s; 0 = none. */
  hit: number
}

export interface CarPhysics {
  readonly car: CarSim
  /** Place on the road at s, lat, pointing along it, at speed v. */
  reset(s: number, lat: number, v: number): void
  /** Exactly STEP seconds. Allocates nothing. Deterministic. */
  step(c: Controls): void
  setAssists(a: Assists): void
}
// physics/index.ts: export function createCar(t: LoadedTrack, a?: Assists): CarPhysics

// ---------------------------------------------------------------- coach

/** off: nothing. light: when to brake and when to go. full: also how much, how fast, and where on the road. */
export type CoachLevel = 'off' | 'light' | 'full'

/** One corner, or a run of corners taken as one. All places are s, metres, 0..length; a later one can be smaller past the line. */
export interface CoachCorner {
  /** "Turn 5", "Turns 8 and 9" */
  label: string
  side: 'left' | 'right'
  /** null = no braking needed. */
  brakeFrom: number | null
  turnIn: number
  apex: number
  /** Where full throttle is possible again. */
  fullFrom: number
  /** m/s at the slowest point. */
  speed: number
  gear: number
  /** Hardest pedal wanted, 0..1. */
  brakePeak: number
}

/** A lap an ordinary player can copy, worked out from the road and the player's own car. Per track sample, like TrackModel. */
export interface CoachPlan {
  n: number
  step: number
  /** Metres right of the centreline. */
  lat: Float32Array
  /** m/s */
  v: Float32Array
  /** Pedals the plan uses here, 0..1. */
  brake: Float32Array
  throttle: Float32Array
  corners: CoachCorner[]
}

/** flat: throttle down. ready: lift is near. brake: on the brakes. ease: letting the brake off into the corner. turn: neither pedal much. power: feeding the throttle in. */
export type CoachPhase = 'flat' | 'ready' | 'brake' | 'ease' | 'turn' | 'power'

/** For THIS car at THIS speed, not the plan's: arrive slower and the braking point comes later. One object, refilled. */
export interface CoachNow {
  phase: CoachPhase
  /** The corner being approached or driven; null on a lap with none ahead. */
  corner: CoachCorner | null
  /** Metres and seconds until the brakes are needed; 0 while braking; Infinity when none are needed before the next corner. */
  brakeInM: number
  brakeInS: number
  /** Pedals wanted now, 0..1. throttle = the most the car can use here. */
  brake: number
  throttle: number
  /** m/s to be down to at the slowest point ahead. */
  target: number
  /** m/s faster than the car can be here and still make the corner; <= 0 = fine. */
  over: number
}

/** Said once, just after a corner. Metres: + = later than the plan. km/h: + = faster than the plan. null = did not apply. */
export interface CornerNote {
  corner: CoachCorner
  /** Good news wins ties. */
  kind: 'good' | 'early-brake' | 'late-brake' | 'slow-apex' | 'early-power' | 'late-power' | 'wide'
  brakeM: number | null
  apexKmh: number
  powerM: number | null
}

export interface Coach {
  readonly plan: CoachPlan
  readonly now: Readonly<CoachNow>
  /** Once per screen frame while driving. Allocates nothing. */
  update(car: Readonly<CarSim>, dt: number): Readonly<CoachNow>
  /** The note for the corner just finished, once; else null. */
  takeNote(): CornerNote | null
  /** The car was moved: forget what came before. */
  reset(): void
}
// coach/index.ts: export function createCoach(t: LoadedTrack): Coach

// ---------------------------------------------------------------- view and sound

export type DriveCamera = 'chase' | 'far' | 'onboard'

export interface GhostPose { s: number; lat: number; v: number; brake: boolean; drs: boolean }

/** self: the player's own earlier lap. driver: a real driver's. They must look different at a glance. */
export type GhostKind = 'self' | 'driver'
/** How a sector or lap went against the lap being chased. best = a new personal best lap. */
export type Verdict = 'best' | 'faster' | 'slower'

export interface ViewOptions { /** Absent = driver. */ ghostKind?: GhostKind; color: string; number: number; code: string; ghostColor: string; calm: boolean; camera: DriveCamera }

export interface DriveView {
  resize(w: number, h: number): void
  setCamera(c: DriveCamera): void
  setGhostColor(hex: string): void
  setGhostKind(k: GhostKind): void
  /** The plan to paint on the road, and how much of it. Call again to change; null = nothing. */
  setCoach(plan: CoachPlan | null, level: CoachLevel): void
  /** Before each render: what the coach says now. null = no advice (before the start, paused, off the road). */
  coachNow(now: Readonly<CoachNow> | null): void
  /** The player has just crossed the line. A short flourish in the world; never hides the road. */
  lapFlash(v: Verdict): void
  /** Draw one frame. dt = wall seconds since the last. ghost null = not shown. */
  render(car: Readonly<CarSim>, ghost: GhostPose | null, dt: number): void
  readonly stats: { cpuMs: number; dpr: number; calls: number; triangles: number }
  dispose(): void
}
// view/index.ts: export function createView(host: HTMLElement, t: LoadedTrack, o: ViewOptions): DriveView

/** count: one of the three start counts. go: the car is yours. void: this lap no longer counts. */
export type Cue = 'count' | 'go' | 'void' | `sector-${Exclude<Verdict, 'best'>}` | `lap-${Verdict}`
  /** Coach. ready: braking is about a second away. brake: now. power: back on the throttle. */
  | 'coach-ready' | 'coach-brake' | 'coach-power'

export interface DriveAudio {
  /** Must be called from a click or key press. */
  start(): Promise<void>
  update(car: Readonly<CarSim>, dt: number): void
  /** A short synthesised signal over the engine. Safe at any time; silent when sound is not running. */
  cue(c: Cue): void
  setVolume(v: number): void
  suspend(): void
  dispose(): void
}
// audio/index.ts: export function createAudio(): DriveAudio
// input/index.ts: export function createInput(s?: InputSettings): InputSource
// game/index.tsx: export default (the page)
