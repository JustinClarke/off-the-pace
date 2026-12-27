// What makes one circuit look like itself. Data only, no three.js: the builders read it, and where it says nothing they
// build what every circuit gets.

/** s in metres; may wrap past the line. */
export interface Span { from: number; to: number; side: 'L' | 'R' | 'both' }

/** 0 long balconies, 1 shuttered windows, 2 round white bays, 3 upright ribs, 4 low and white with decks, 5 a garden wall, 6 arched. */
export type FrontKind = 0 | 1 | 2 | 3 | 4 | 5 | 6

/** A building of its own. past = its front beyond the wall; a world place is the middle of it, long side along `heading` degrees. */
export interface Landmark {
  at: { s: number; side: 'L' | 'R'; past: number } | { x: number; z: number; heading: number }
  round?: boolean
  wide: number
  deep: number
  high: number
  tone: string
  kind: FrontKind
  /** A sloped roof of this height above `high`. */
  roof?: { colour: string; rise: number }
  /** Two domed towers of this radius at its ends. */
  domes?: { radius: number; colour: string }
  /** A glass canopy over the pavement, this far out from the front. */
  canopy?: number
}

export interface DayLight {
  /** Degrees: the game's heading towards the sun, and its height. */
  sun: { yaw: number; up: number }
  exposure: number
  fogK: number
  /** Linear light, straight into the shaders. */
  sunColour: [number, number, number]
  skyColour: [number, number, number]
  zenith: string
  middle: string
  horizon: string
  /** Bake building shade. Nothing bakes it yet. */
  shade: boolean
}

export interface Identity {
  /** Race ids this applies to. */
  races: string[]
  /** 'dusk' if not said. */
  light?: 'dusk' | 'day'
  /** Needed when light is 'day'. */
  day?: DayLight
  /** foot = width of the kerbstone, and again of the slab, at the foot of the wall. */
  verge?: { kind: 'paved'; asphalt: string; slab: string; kerbstone: string; foot: number; brick?: { colour: string; spans: Span[] }; skirt: string; kerbRed?: { from: number; to: number } }
  /** Sizes width, height; past = centre beyond the wall; foot = bottom above the ground. */
  boards?: { brake: [number, number]; corner: [number, number]; brakePast: number; cornerPast: number; brakeFoot: number; cornerFoot: number; small?: Span & { size: [number, number]; past: number } }
  /** No fronts nearer than this. */
  keepClear?: (Span & { past: number })[]
  walls?: { rail: number; panel: number; railColour: string; panelColours: string[]; endPosts?: string }
  bank?: { colour: string; course: number; arches: boolean }
  fence?: 'some' | 'all'
  /** false = no tree lines and no woods. */
  woods: boolean
  gravel: boolean
  stands: 'auto' | (Span & { past: number; deep: number; high: number; roof: boolean; seats: string })[]
  lamps?: { kind: 'mast' | 'street'; high: number; past: number; every: number; lit: boolean }
  /** Metres of sight line kept clear of buildings; 210 if not said. */
  look?: number
  town?: {
    palette: string[]
    lit: number
    /** kind: how the front is drawn. awning: canvas over the shops on some of them. */
    rows: (Span & { low: number; high: number; past: number; deep: number; awning?: string; kind?: FrontKind })[]
    /** Boxes scattered up the raised ground, and low ones on the flat land that is neither. */
    hillside?: { count: number; low: number; trees: number }
    /** Low houses close behind the wall that make a terrace of the gaps; a planted wall where there is no room for one. */
    fill?: (Span & { low: number; high: number; past: number })[]
    /** Houses scattered in an ellipse of the world, turned by `turn` radians: the far shore, the top of the rock. */
    clusters?: { x: number; z: number; rx: number; rz: number; turn: number; count: number; low: number; high: number }[]
    /** Blocks standing on a roof over the road: s of the middle, width along it, depth, height, foot above the road. */
    roofs?: { s: number; wide: number; deep: number; high: number; foot: number }[]
    /** On one side, the tallest a front may be above the road: [s, metres], straight lines between. */
    highest?: { side: 'L' | 'R'; at: [number, number][] }
  }
  trees?: { kind: 'pine' | 'broad' | 'cypress' | 'palm'; span: Span; every: number; past: number; high: number }[]
  /** Land that climbs: slope per metre beyond `from` metres of any road, up to `most`, on the inland side of `side`. */
  ground?: { slope: number; most: number; from: number; reach: number; side: Span }
  /** Looking ahead from s, nothing stands within `half` radians of straight on: the sea is there. */
  openViews?: { s: number; half: number }[]
  landmarks?: Landmark[]
  /** A steep wooded rock in the land: centre, half axes, the direction of its long axis, height. */
  rock?: { x: number; z: number; rx: number; rz: number; axis: [number, number]; high: number; wood: string; stone: string }
  /** On the sky: a mountain and a flat sea horizon, by yaw and half width in degrees. */
  sky?: { mountain: { yaw: number; half: number; low: number; high: number; colour: string; foot: string }; sea: { yaw: number; half: number; colour: string } }
  water?: {
    y: number
    shore: Span
    shorePast: number
    /** Where the shore stands further off, eased over `ease` metres at each end. */
    wider?: Span & { past: number }
    ease: number
    outer: [number, number][]
    deep: string
    shallow: string
    quay: string
    piers: { a: [number, number]; b: [number, number]; boats: 'big' | 'small' }[]
    /** Boats moored along the shore itself. */
    moorings?: Span
    boats: { big: number; small: number }
  }
  tunnels?: { from: number; to: number; high: number; right: number; left: number; open: 'L' | 'R' | null; lampSide: 'L' | 'R'; exposure: number }[]
  bridges?: { s: number; colour: string; under: number }[]
  /** Name of a builder function, loaded only for this circuit. */
}
