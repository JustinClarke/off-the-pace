// One choice that sets the aids and the coach together. Gears stay as they are: which buttons to use is not a matter of help.
import { assistsKey, type Settings } from '../core/store'
import { DEFAULT_ASSISTS, type Assists } from '../core/types'

export type PresetId = 'relaxed' | 'normal' | 'alone'
type Shown = Pick<Settings, 'coach' | 'guide'>
interface Preset { id: PresetId; label: string; note: string; assists: Omit<Assists, 'autoGears'>; shown: Shown }

const USUAL = { traction: DEFAULT_ASSISTS.traction, abs: DEFAULT_ASSISTS.abs, stability: DEFAULT_ASSISTS.stability }
/** Normal is what everyone starts with. */
export const PRESETS: Preset[] = [
  { id: 'relaxed', label: 'Relaxed', note: 'The car also helps you brake and steer', assists: { ...USUAL, brakeHelp: true, steerHelp: true }, shown: { coach: 'full', guide: true } },
  { id: 'normal', label: 'Normal', note: 'You steer and brake, with a coach and a line', assists: USUAL, shown: { coach: 'full', guide: true } },
  { id: 'alone', label: 'On your own', note: 'No aids, no coach, no line', assists: { traction: 'off', abs: false, stability: false }, shown: { coach: 'off', guide: false } },
]

/** The preset in force, or null for a mix of the player's own. */
export const presetOf = (a: Assists, s: Settings) =>
  PRESETS.find((p) => assistsKey({ ...p.assists, autoGears: a.autoGears }) === assistsKey(a) && p.shown.coach === s.coach && p.shown.guide === s.guide) ?? null

export function applyPreset(id: PresetId, a: Assists, s: Settings): { assists: Assists; settings: Settings } {
  const p = PRESETS.find((x) => x.id === id)!
  return { assists: { ...p.assists, autoGears: a.autoGears }, settings: { ...s, ...p.shown } }
}
