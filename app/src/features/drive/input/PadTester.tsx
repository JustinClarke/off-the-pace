// A panel that shows what the browser hears from the controller, next to what the car is told. For finding out why a pad misbehaves.
// Self-contained: <PadTester onClose={..} settings={..} />. It has its own input source and never touches the page's.
import { useEffect, useRef, useState } from 'react'
import '../../replay/core/theme.css'
import type { InputSettings, InputSource } from '../core/types'
import { BTN, BUTTON_COUNT } from './bindings'
import { createInput, DEFAULT_INPUT } from './index'
import { PadReader, type PadLayout } from './pad'
import { lockFor } from './steering'
import './pad-tester.css'

const LAYOUT: Record<PadLayout, string> = {
  standard: 'Standard, mapped by the browser',
  'ds4-hid': 'DualShock 4, raw order A',
  'ds4-linux': 'DualShock 4, raw order B',
  generic: 'Unknown, read as standard',
}
const PS = ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right', 'PS', 'Touchpad']
const XB = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right', 'Xbox', '']

interface Shot {
  label: string; id: string; mapping: string; layout: PadLayout; names: string[]
  lx: number; ly: number; rx: number; ry: number; l2: number; r2: number
  down: number[]
  axes: number[]
  raw: { on: boolean; value: number }[]
  steer: number; throttle: number; brake: number
  rate: number
  rumble: boolean
}

const fix = (v: number, n = 2) => (v < 0 ? '−' : ' ') + Math.abs(v).toFixed(n)
const pct = (v: number) => `${Math.round(v * 100)}%`

function Stick({ name, x, y, dead }: { name: string; x: number; y: number; dead?: number }) {
  return (
    <figure className="dr-pt-stick">
      <svg viewBox="-50 -50 100 100" role="img" aria-label={`${name}: ${fix(x)} across, ${fix(y)} down`}>
        <circle r="45" className="dr-pt-gate" />
        {dead !== undefined && <rect x={-45 * dead} y="-45" width={90 * dead} height="90" className="dr-pt-dead" />}
        <path d="M-45 0H45M0-45V45" className="dr-pt-cross" />
        <path d={`M0 0L${x * 45} ${y * 45}`} className="dr-pt-arm" />
        <circle cx={x * 45} cy={y * 45} r="6" className="dr-pt-dot" />
      </svg>
      <figcaption>{name}<span className="rp-mono">{fix(x)} {fix(y)}</span></figcaption>
    </figure>
  )
}

function Bar({ name, value, raw, both, tone }: { name: string; value: number; raw?: number; both?: boolean; tone?: string }) {
  const at = (v: number) => (both ? 50 + v * 50 : v * 100)
  const from = both ? Math.min(50, at(value)) : 0
  return (
    <div className="dr-pt-bar">
      <span>{name}</span>
      <div className={both ? 'dr-pt-track dr-pt-both' : 'dr-pt-track'} style={{ '--tone': tone } as React.CSSProperties}>
        <i style={{ left: `${from}%`, width: `${both ? Math.abs(value) * 50 : value * 100}%` }} />
        {raw !== undefined && <b style={{ left: `${at(raw)}%` }} />}
      </div>
      <span className="rp-mono">{both ? fix(value) : pct(value)}</span>
    </div>
  )
}

export default function PadTester({ onClose, settings = DEFAULT_INPUT }: { onClose?: () => void; settings?: InputSettings }) {
  const [shot, setShot] = useState<Shot | null>(null)
  const [kmh, setKmh] = useState(200)
  const speed = useRef(200 / 3.6)
  const input = useRef<InputSource | null>(null)
  const shake = useRef({ until: 0, strong: 0, weak: 0 })

  useEffect(() => { speed.current = kmh / 3.6 }, [kmh])
  useEffect(() => { input.current?.configure(settings) }, [settings])
  useEffect(() => {
    const src = createInput(settings, { keyboard: false })
    input.current = src
    const readers = new Map<number, PadReader>()
    let id = 0, last = performance.now(), shown = 0
    let reports = 0, stamp = 0, since = last, rate = 0
    const tick = (now: number) => {
      id = requestAnimationFrame(tick)
      const c = src.poll(Math.min(0.1, (now - last) / 1000), speed.current)
      last = now
      const s = shake.current
      if (now < s.until) src.rumble(s.strong, s.weak)
      else if (s.until) { s.until = 0; src.rumble(0, 0) }

      let gp: Gamepad | null = null
      for (const g of navigator.getGamepads?.() ?? []) if (g && g.connected && (!gp || g.timestamp > gp.timestamp)) gp = g
      if (!gp) { readers.clear(); setShot(null); return }
      if (gp.timestamp !== stamp) { stamp = gp.timestamp; reports++ }
      if (now - since > 1000) { rate = Math.round((reports * 1000) / (now - since)); reports = 0; since = now }
      let r = readers.get(gp.index)
      if (!r || r.id !== gp.id) readers.set(gp.index, r = new PadReader(gp))
      const p = r.read(gp)
      if (now - shown < 30) return
      shown = now
      setShot({
        label: r.device.label, id: gp.id, mapping: gp.mapping, layout: r.layout, names: r.device.family === 'xbox' ? XB : PS,
        lx: p.lx, ly: p.ly, rx: p.rx, ry: p.ry, l2: p.l2, r2: p.r2, down: [...p.down],
        axes: [...gp.axes], raw: gp.buttons.map((b) => ({ on: b.pressed, value: b.value })),
        steer: c.steer, throttle: c.throttle, brake: c.brake, rate,
        rumble: !!(gp as unknown as { vibrationActuator?: unknown }).vibrationActuator,
      })
    }
    id = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(id); src.dispose(); input.current = null }
    // One source for the life of the panel; settings reach it through configure().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const buzz = (strong: number, weak: number) => { shake.current = { until: performance.now() + 700, strong, weak } }

  return (
    <section className="rp-root rp-panel dr-pt" aria-label="Controller test">
      <header>
        <h2 className="rp-display">{shot ? shot.label : 'Controller test'}</h2>
        {shot && <p>{LAYOUT[shot.layout]}</p>}
        {onClose && <button type="button" className="rp-btn" onClick={onClose}>Close</button>}
      </header>

      {!shot ? (
        <div className="dr-pt-none">
          <p className="rp-display">Press any button on the controller</p>
          <p>The browser only shows a controller after its first press. Plug it in, or pair it in Bluetooth settings: hold Share and PS until the light flashes.</p>
        </div>
      ) : (
        <>
          <div className="dr-pt-live">
            <div className="dr-pt-sticks">
              <Stick name="Left stick" x={shot.lx} y={shot.ly} dead={settings.deadZone} />
              <Stick name="Right stick" x={shot.rx} y={shot.ry} />
            </div>
            <div className="dr-pt-bars">
              <h3 className="rp-label">What the car is told</h3>
              <Bar name="Steering" value={shot.steer} raw={shot.lx} both tone="var(--rp-text)" />
              <Bar name="Throttle" value={shot.throttle} raw={shot.r2} tone="var(--rp-green)" />
              <Bar name="Brake" value={shot.brake} raw={shot.l2} tone="var(--rp-red)" />
              <p className="dr-pt-key">The bar is what the car gets. The thin mark is the stick or trigger itself.</p>
              <label className="dr-pt-speed">
                <span>As if at</span>
                <input type="range" min={0} max={330} step={10} value={kmh} onChange={(e) => setKmh(Number(e.target.value))} aria-label="Speed" />
                <span className="rp-mono">{kmh} km/h</span>
              </label>
              <p className="dr-pt-key">Full stick turns the wheels {pct(lockFor(kmh / 3.6, settings.sensitivity))} of the way at this speed.</p>
            </div>
          </div>

          <ul className="dr-pt-buttons" aria-label="Buttons">
            {Array.from({ length: BUTTON_COUNT }, (_, i) => i).filter((i) => shot.names[i] && (i !== BTN.TOUCHPAD || shot.names === PS)).map((i) => (
              <li key={i} data-on={shot.down[i] ? '' : undefined}>{shot.names[i]}</li>
            ))}
          </ul>

          <div className="dr-pt-rumble">
            <span className="rp-label">Rumble</span>
            {shot.rumble ? (
              <>
                <button type="button" className="rp-btn" onClick={() => buzz(1, 0)}>Heavy</button>
                <button type="button" className="rp-btn" onClick={() => buzz(0, 1)}>Light</button>
                {settings.rumble === 0 && <span>Rumble is turned off in the settings.</span>}
              </>
            ) : <span>This browser cannot shake this controller.</span>}
          </div>

          <details className="dr-pt-raw" open>
            <summary className="rp-label">Raw readings</summary>
            <p className="rp-mono">{shot.id}</p>
            <p className="rp-mono">mapping “{shot.mapping || 'none'}” · {shot.axes.length} axes · {shot.raw.length} buttons · {shot.rate} new readings a second</p>
            <ol className="rp-mono">{shot.axes.map((v, i) => <li key={i}><small>axis {i}</small>{fix(v, 3)}</li>)}</ol>
            <ol className="rp-mono" start={0}>{shot.raw.map((b, i) => <li key={i} data-on={b.on ? '' : undefined}><small>{i}</small>{b.value.toFixed(2)}</li>)}</ol>
          </details>
        </>
      )}
    </section>
  )
}
