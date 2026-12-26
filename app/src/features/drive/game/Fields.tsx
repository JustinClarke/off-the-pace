// The choices shared by the start screen and the pause menu.
import type { Assists, CoachLevel } from '../core/types'
import type { Settings } from '../core/store'
import { applyPreset, presetOf, PRESETS } from './presets'

/** `keep`: the note is needed to tell this from its neighbours, so it stays on small screens too. */
function Pick<T extends string>({ label, note, keep, value, options, onPick }: { label: string; note: string; keep?: boolean; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="dr-field" data-keep-note={keep} role="radiogroup" aria-label={label}>
      <div><b>{label}</b><small>{note}</small></div>
      <div className="dr-seg">
        {options.map(([v, text]) => <button key={v} type="button" data-nav role="radio" aria-checked={v === value} onClick={() => onPick(v)}>{text}</button>)}
      </div>
    </div>
  )
}
const ONOFF: ['on' | 'off', string][] = [['off', 'Off'], ['on', 'On']]

export function AidsFields({ value: a, onChange }: { value: Assists; onChange: (a: Assists) => void }) {
  return (
    <div className="dr-fields">
      <Pick label="Traction control" note="Stops the rear wheels spinning" value={a.traction} options={[['off', 'Off'], ['low', 'Low'], ['high', 'High']]} onPick={(traction) => onChange({ ...a, traction })} />
      <Pick label="Anti-lock brakes" note="Stops the wheels locking" value={a.abs ? 'on' : 'off'} options={ONOFF} onPick={(v) => onChange({ ...a, abs: v === 'on' })} />
      <Pick label="Stability" note="Catches a slide for you" value={a.stability ? 'on' : 'off'} options={ONOFF} onPick={(v) => onChange({ ...a, stability: v === 'on' })} />
      <Pick label="Gears" note="Change them yourself or not" value={a.autoGears ? 'auto' : 'manual'} options={[['manual', 'Manual'], ['auto', 'Automatic']]} onPick={(v) => onChange({ ...a, autoGears: v === 'auto' })} />
      <Pick keep label="Brake help" note="The car brakes if you are too late" value={a.brakeHelp ? 'on' : 'off'} options={ONOFF} onPick={(v) => onChange({ ...a, brakeHelp: v === 'on' })} />
      <Pick keep label="Steering help" note="Leans towards the racing line" value={a.steerHelp ? 'on' : 'off'} options={ONOFF} onPick={(v) => onChange({ ...a, steerHelp: v === 'on' })} />
    </div>
  )
}

/** The one choice most people need. The rest is there for those who want it. */
export function PresetField({ assists, settings, onPick }: { assists: Assists; settings: Settings; onPick: (a: Assists, s: Settings) => void }) {
  const now = presetOf(assists, settings)
  return (
    <div className="dr-preset">
      <div className="dr-seg" role="radiogroup" aria-label="How much help">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" data-nav role="radio" aria-checked={p === now} onClick={() => { const n = applyPreset(p.id, assists, settings); onPick(n.assists, n.settings) }}>{p.label}</button>
        ))}
      </div>
      <p className="dr-fine">{now?.note ?? 'Your own mix'}.</p>
    </div>
  )
}

export function aidsText(a: Assists): string {
  const on = [a.traction !== 'off' && `Traction ${a.traction}`, a.abs && 'Anti-lock', a.stability && 'Stability', a.autoGears && 'Automatic gears', a.brakeHelp && 'Brake help', a.steerHelp && 'Steering help'].filter(Boolean)
  return on.length ? on.join(' · ') : 'No aids'
}

function Slide({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return (
    <label className="dr-slide">
      <b>{label}</b>
      <input type="range" data-nav min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={(e) => onChange(Number(e.target.value))} />
      <output className="rp-mono">{show}</output>
    </label>
  )
}
const LEVELS: [CoachLevel, string][] = [['off', 'Off'], ['light', 'When'], ['full', 'Full']]
/** What the player is told. None of it touches the car, so none of it splits the saved laps. */
export function CoachFields({ value: s, onChange }: { value: Settings; onChange: (s: Settings) => void }) {
  return (
    <div className="dr-fields">
      <Pick keep label="Coach" note={s.coach === 'off' ? 'Tells you when to brake. You do the driving' : s.coach === 'light' ? 'Tells you when to brake and when to go' : 'Tells you when, how hard and how fast'} value={s.coach} options={LEVELS} onPick={(coach) => onChange({ ...s, coach })} />
      <Pick label="Coach sounds" note="Get ready, brake, power" value={s.coachSound ? 'on' : 'off'} options={ONOFF} onPick={(v) => onChange({ ...s, coachSound: v === 'on' })} />
      <GuideField value={s} onChange={onChange} />
    </div>
  )
}
function GuideField({ value: s, onChange }: { value: Settings; onChange: (s: Settings) => void }) {
  return <Pick keep label="Racing line" note="Painted on the road: where to be" value={s.guide ? 'on' : 'off'} options={ONOFF} onPick={(v) => onChange({ ...s, guide: v === 'on' })} />
}
const pct = (v: number) => `${Math.round(v * 100)}%`

export function SettingsFields({ value: s, onChange }: { value: Settings; onChange: (s: Settings) => void }) {
  return (
    <div className="dr-fields">
      <Slide label="Volume" value={s.volume} min={0} max={1} step={0.05} show={pct(s.volume)} onChange={(volume) => onChange({ ...s, volume })} />
      <Slide label="Steering" value={s.sensitivity} min={0.5} max={1.5} step={0.05} show={pct(s.sensitivity)} onChange={(sensitivity) => onChange({ ...s, sensitivity })} />
      <Slide label="Dead zone" value={s.deadZone} min={0} max={0.3} step={0.01} show={pct(s.deadZone)} onChange={(deadZone) => onChange({ ...s, deadZone })} />
      <Slide label="Rumble" value={s.rumble} min={0} max={1} step={0.05} show={pct(s.rumble)} onChange={(rumble) => onChange({ ...s, rumble })} />
    </div>
  )
}
