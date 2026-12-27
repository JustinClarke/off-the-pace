// Monaco on a race afternoon: sun, a street from rail to rail, and boards behind the walls.
import type { Identity } from './types'

export const MONACO: Identity = {
  races: ['2025_8'],
  light: 'day',
  day: {
    // Late May, three in the afternoon.
    sun: { yaw: -17, up: 60 },
    exposure: 1,
    fogK: 0.00055,
    sunColour: [1.15, 1.08, 0.92],
    skyColour: [0.3, 0.39, 0.56],
    zenith: '#3f78bd',
    middle: '#79a3d2',
    horizon: '#b9d3ea',
    shade: true,
  },
  verge: {
    kind: 'paved', asphalt: '#77767a', slab: '#a4a199', kerbstone: '#b8b2a6', foot: 0.3, skirt: '#b9a78c',
    brick: { colour: '#815442', spans: [{ from: 1235, to: 1310, side: 'L' }] },
    kerbRed: { from: 2085, to: 2135 },
  },
  walls: { rail: 0.85, panel: 0.15, railColour: '#a3a7a4', panelColours: ['#1c4f8a', '#1f6b52', '#c23b2e', '#d9b52c'], endPosts: '#d8452a' },
  bank: { colour: '#cdb89a', course: 0.45, arches: true },
  fence: 'all',
  woods: false,
  gravel: false,
  // Scaffold stands, set back where they would hide a board.
  stands: [
    { from: 2380, to: 2480, side: 'R', past: 1, deep: 8, high: 6, roof: false, seats: '#3d67b0' },
    { from: 2480, to: 2520, side: 'R', past: 7, deep: 6, high: 6, roof: false, seats: '#3d67b0' },
    { from: 2560, to: 2668, side: 'R', past: 6, deep: 6, high: 6, roof: false, seats: '#3d67b0' },
  ],
  trees: [
    { kind: 'pine', span: { from: 3075, to: 3260, side: 'R' }, every: 9, past: 2, high: 12.5 },
    { kind: 'pine', span: { from: 2150, to: 2400, side: 'R' }, every: 9, past: 2, high: 12 },
    { kind: 'broad', span: { from: 1010, to: 1200, side: 'R' }, every: 7, past: 2, high: 10 },
    { kind: 'broad', span: { from: 960, to: 1100, side: 'L' }, every: 16, past: 3, high: 8 },
    { kind: 'broad', span: { from: 1110, to: 1340, side: 'L' }, every: 14, past: 3, high: 8 },
    { kind: 'broad', span: { from: 2640, to: 2870, side: 'R' }, every: 11, past: 3, high: 8 },
    { kind: 'palm', span: { from: 690, to: 780, side: 'L' }, every: 11, past: 1.5, high: 8 },
    { kind: 'palm', span: { from: 860, to: 900, side: 'R' }, every: 9, past: 2, high: 8 },
    { kind: 'palm', span: { from: 1140, to: 1300, side: 'R' }, every: 10, past: 2, high: 7.5 },
    { kind: 'cypress', span: { from: 2982, to: 2990, side: 'R' }, every: 6, past: 1.5, high: 9 },
  ],
  openViews: [{ s: 1372, half: 0.4 }],
  rock: { x: 60, z: 575, rx: 210, rz: 70, axis: [0.97, -0.25], high: 55, wood: '#4a5a3a', stone: '#8d8a80' },
  sky: { mountain: { yaw: -104, half: 75, low: 10, high: 14, colour: '#879dad', foot: '#475856' }, sea: { yaw: 76, half: 80, colour: '#455c6e' } },
  landmarks: [
    // The casino, with its two domed towers.
    { at: { s: 812, side: 'R', past: 6 }, wide: 44, deep: 20, high: 15, tone: '#e6d9b8', kind: 6, roof: { colour: '#5f8f7d', rise: 3 }, domes: { radius: 3, colour: '#5f8f7d' } },
    // The hotel opposite, five blocks under a slate roof.
    { at: { s: 782, side: 'L', past: 2.5 }, wide: 21.5, deep: 16, high: 24, tone: '#ece4d2', kind: 6, roof: { colour: '#5b6068', rise: 4 } },
    { at: { s: 804, side: 'L', past: 2.5 }, wide: 21.5, deep: 16, high: 24, tone: '#ece4d2', kind: 6, roof: { colour: '#5b6068', rise: 4 } },
    { at: { s: 826, side: 'L', past: 2.5 }, wide: 21.5, deep: 16, high: 24, tone: '#ece4d2', kind: 6, roof: { colour: '#5b6068', rise: 4 }, canopy: 2.2 },
    { at: { s: 848, side: 'L', past: 2.5 }, wide: 21.5, deep: 16, high: 24, tone: '#ece4d2', kind: 6, roof: { colour: '#5b6068', rise: 4 } },
    { at: { s: 870, side: 'L', past: 2.5 }, wide: 21.5, deep: 16, high: 24, tone: '#ece4d2', kind: 6, roof: { colour: '#5b6068', rise: 4 } },
    // The round hotel and the arcade below it.
    { at: { s: 735, side: 'L', past: 14 }, round: true, wide: 36, deep: 36, high: 28, tone: '#ded3bd', kind: 0 },
    ...[695, 706, 717, 728, 739, 750, 761].map((s) => ({ at: { s, side: 'L' as const, past: 1.5 }, wide: 10, deep: 4, high: 4.5, tone: '#d9c9a4', kind: 6 as const })),
    { at: { s: 145, side: 'L', past: 7 }, round: true, wide: 26, deep: 26, high: 38, tone: '#dccbac', kind: 0 },
    { at: { s: 1118, side: 'L', past: 5 }, wide: 20, deep: 14, high: 36, tone: '#a08a68', kind: 0 },
    // The stepped hotel over the hairpin.
    { at: { s: 1244, side: 'R', past: 6 }, wide: 60, deep: 16, high: 12, tone: '#e0d6c4', kind: 0 },
    { at: { s: 1244, side: 'R', past: 10 }, wide: 46, deep: 12, high: 18, tone: '#e0d6c4', kind: 0 },
    // The pink tower by the sea, and the restaurant inside the last corner but one.
    { at: { x: 376, z: -392, heading: 120 }, wide: 22, deep: 18, high: 30, tone: '#d8b5a5', kind: 0 },
    // The round bastion at the end of the rock.
    { at: { x: -100, z: 590, heading: 0 }, round: true, wide: 18, deep: 18, high: 14, tone: '#b8a98c', kind: 5 },
    { at: { x: -180, z: 505, heading: 90 }, wide: 18, deep: 8, high: 7, tone: '#e8ddc6', kind: 6, roof: { colour: '#a8553a', rise: 2 } },
  ],
  lamps: { kind: 'street', high: 8, past: 1, every: 36, lit: false },
  // Board 9 is in the tunnel: a smaller one, to fit between wall and roof.
  boards: { brake: [2.8, 1.4], corner: [4.8, 2.4], brakePast: 1.9, cornerPast: 1.8, brakeFoot: 1.7, cornerFoot: 2.2, small: { from: 1490, to: 1870, side: 'L', size: [3.4, 1.7], past: 1.1 } },
  tunnels: [{ from: 1490, to: 1870, high: 5.6, right: 0.4, left: 2.8, open: 'L', lampSide: 'R', exposure: 1.35 }],
  keepClear: [{ from: 2085, to: 2145, side: 'R', past: 7 }],
  water: {
    y: -1.6,
    shore: { from: 1450, to: 2885, side: 'L' },
    shorePast: 12,
    wider: { from: 1880, to: 2060, side: 'L', past: 30 },
    ease: 20,
    outer: [[-147, 484], [20, 440], [151, 390], [330, 470], [700, 800], [1400, 300], [900, -900], [450, -480]],
    deep: '#135679',
    shallow: '#1b5a6a',
    quay: '#b5ad9d',
    piers: [
      { a: [-228, 116], b: [-186, 401], boats: 'big' },
      { a: [-197, 119], b: [-142, 389], boats: 'big' },
      { a: [131, 8], b: [153, 148], boats: 'big' },
      { a: [-40, 321], b: [-2, 452], boats: 'small' },
    ],
    moorings: { from: 2180, to: 2640, side: 'L' },
    boats: { big: 110, small: 50 },
  },
  ground: { slope: 0.38, most: 130, from: 60, reach: 400, side: { from: 3000, to: 1100, side: 'L' } },
  town: {
    palette: ['#dccdaa', '#c9b48a', '#d09d8a', '#e4e1d8', '#c98f68'],
    lit: 0,
    rows: [
      // The start straight and the first corner.
      { from: 2990, to: 3085, side: 'L', low: 20, high: 24, past: 2, deep: 12, kind: 3 },
      { from: 3085, to: 100, side: 'L', low: 22, high: 28, past: 2, deep: 12, awning: '#3d67b0' },
      { from: 100, to: 260, side: 'L', low: 18, high: 32, past: 2, deep: 12 },
      // The climb, and round the top.
      { from: 260, to: 640, side: 'L', low: 14, high: 28, past: 2, deep: 12 },
      { from: 640, to: 690, side: 'L', low: 14, high: 22, past: 3, deep: 12 },
      { from: 690, to: 880, side: 'L', low: 17, high: 25, past: 12, deep: 14, kind: 1 },
      { from: 770, to: 860, side: 'R', low: 13, high: 17, past: 6, deep: 14, kind: 1 },
      { from: 880, to: 1100, side: 'L', low: 13, high: 20, past: 2, deep: 12, kind: 1 },
      { from: 1100, to: 1340, side: 'L', low: 14, high: 24, past: 3, deep: 12 },
      { from: 1214, to: 1300, side: 'R', low: 15, high: 18, past: 6, deep: 14 },
      { from: 1320, to: 1385, side: 'R', low: 24, high: 30, past: 3, deep: 14 },
      // The harbour.
      { from: 1900, to: 2020, side: 'L', low: 8, high: 8, past: 8, deep: 12, kind: 4 },
      { from: 1872, to: 2060, side: 'R', low: 17, high: 29, past: 2, deep: 12 },
      { from: 2060, to: 2145, side: 'R', low: 14, high: 22, past: 2, deep: 12, kind: 2 },
      { from: 2145, to: 2345, side: 'R', low: 14, high: 24, past: 2, deep: 12 },
      { from: 2385, to: 2520, side: 'R', low: 14, high: 22, past: 14, deep: 12 },
      { from: 2885, to: 2990, side: 'L', low: 14, high: 20, past: 2, deep: 12, kind: 1 },
    ],
    hillside: { count: 640, low: 190, trees: 260 },
    fill: [
      { from: 640, to: 770, side: 'R', low: 4.5, high: 8, past: 4 },
      { from: 960, to: 1110, side: 'R', low: 4.5, high: 8, past: 4 },
      { from: 960, to: 1110, side: 'L', low: 7, high: 11, past: 2 },
      { from: 1110, to: 1340, side: 'L', low: 5, high: 10, past: 2 },
      { from: 1110, to: 1210, side: 'R', low: 4.5, high: 7, past: 3 },
      { from: 2640, to: 2885, side: 'R', low: 4.5, high: 9, past: 3 },
      { from: 2885, to: 2990, side: 'L', low: 5, high: 9, past: 2 },
    ],
    clusters: [
      // The far shore, seen over the water from the climb and the corners above it.
      { x: 270, z: 520, rx: 150, rz: 70, turn: -0.3, count: 70, low: 7, high: 20 },
      { x: 560, z: 660, rx: 190, rz: 110, turn: 0.75, count: 80, low: 10, high: 38 },
      { x: 930, z: 720, rx: 170, rz: 130, turn: 0, count: 70, low: 14, high: 46 },
      { x: -330, z: 560, rx: 110, rz: 80, turn: 0.2, count: 40, low: 7, high: 18 },
      // The old town along the top of the rock.
      { x: 60, z: 575, rx: 165, rz: 38, turn: -0.252, count: 40, low: 8, high: 14 },
    ],
    roofs: [{ s: 1522, wide: 30, deep: 17, high: 16, foot: 7.6 }, { s: 1556, wide: 30, deep: 17, high: 13, foot: 7.6 }, { s: 1592, wide: 32, deep: 16, high: 16, foot: 7.6 }, { s: 1628, wide: 30, deep: 16, high: 10, foot: 7.6 }],
    highest: { side: 'R', at: [[1875, 30], [2005, 30], [2085, 25], [2205, 17], [2265, 11], [2305, 8], [2345, 5], [2400, 5]] },
  },
}
