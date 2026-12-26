import { useEffect, useRef, useState } from 'react'
import type { OnboardViewProps } from '../core/types'
import { Stage, WebGLLostError } from './stage'
import type { Versus } from './versus'
import './onboard.css'

const calmQuery = '(prefers-reduced-motion: reduce)'

/**
 * A race from one car, rebuilt from telemetry. Fills its parent. Throws WebGLUnavailableError or WebGLLostError (stage.ts) into the
 * nearest error boundary when the browser cannot draw 3D, or stops.
 */
export default function OnboardView({ engine, clock, driver, view, onSelectDriver, versus, cue }: OnboardViewProps & {
  /** Two laps and nothing else on the road; `driver` is then the key of the viewer's car. Keep it stable. */
  versus?: Versus
  /** Change it to redraw when something other than the clock has moved. */
  cue?: unknown
}) {
  const root = useRef<HTMLDivElement>(null)
  const canvasHost = useRef<HTMLDivElement>(null)
  const labelHost = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage | null>(null)
  const latest = useRef({ driver, view, onSelectDriver })
  const [missing, setMissing] = useState(false)
  const [gone, setGone] = useState(false)

  useEffect(() => {
    latest.current = { driver, view, onSelectDriver }
  })
  useEffect(() => {
    if (!root.current || !canvasHost.current || !labelHost.current) return
    const box = root.current
    const mq = window.matchMedia(calmQuery)
    const s = new Stage(canvasHost.current, labelHost.current, engine, clock, {
      driver: latest.current.driver,
      view: latest.current.view,
      calm: mq.matches,
      versus,
      onPick: (code) => latest.current.onSelectDriver?.(code),
    })
    stage.current = s
    s.onMissing = setMissing
    s.onGone = () => setGone(true)
    const size = () => s.resize(box.clientWidth, box.clientHeight)
    size()
    const ro = new ResizeObserver(size)
    ro.observe(box)
    const calm = () => s.setCalm(mq.matches)
    mq.addEventListener('change', calm)
    return () => {
      stage.current = null
      ro.disconnect()
      mq.removeEventListener('change', calm)
      s.dispose()
    }
  }, [engine, clock, versus])

  useEffect(() => stage.current?.setDriver(driver), [driver])
  useEffect(() => stage.current?.setView(view), [view])
  useEffect(() => stage.current?.refresh(), [cue])

  if (gone) throw new WebGLLostError('The 3D view was lost')
  const code = versus?.cars[0].driver ?? driver
  const info = engine.race.drivers.find((d) => d.code === code)
  const name = info?.name ?? code
  return (
    <div
      ref={root}
      className="rp-ob"
      role="img"
      aria-label={`3D view of ${name}'s car${versus ? ' and the rival it is compared with' : ''}, reconstructed from telemetry`}
      onClick={(e) => {
        if (!onSelectDriver) return
        const r = e.currentTarget.getBoundingClientRect()
        const code = stage.current?.pick(e.clientX - r.left, e.clientY - r.top)
        if (code) onSelectDriver(code)
      }}
    >
      <div ref={canvasHost} className="rp-ob-host" />
      <div ref={labelHost} className="rp-ob-labels" />
      {/* With no data for the whole race, the page around this view says so. */}
      {missing && info?.hasTelemetry !== false && <p className="rp-ob-missing">{code} is not on track here</p>}
      <p className="rp-ob-caption">Reconstructed from telemetry{versus && '. Side spacing is drawn.'}</p>
    </div>
  )
}
