// Picking another rival or another lap. Only cars and laps the viewer has reached are listed.
import { useMemo } from 'react'
import type { Engine } from '../core/engine'
import { fmtLapTime, surname } from '../core/format'
import { Panel } from '../watch/Panels'
import { Tyre } from '../watch/Tower'
import { bestBefore, lapsFor, newestLap, started, type Pick } from './choose'

interface Props { engine: Engine; me: string; t: number; pick: Pick; onPick: (p: Pick) => void; onClose: () => void }

export function RivalPanel({ engine, me, t, pick, onPick, onClose }: Props) {
  const own = pick.rival === me
  const infos = useMemo(() => new Map(engine.race.drivers.map((d) => [d.code, d])), [engine])
  const order = engine.order(t)
  const name = surname(infos.get(me)!.name)
  const lap = pick.lap
  const best = bestBefore(engine, me, lap, t)
  const earlier = lapsFor(engine, me, me, t).filter((n) => n < lap)
  const mine = [...(earlier.includes(lap - 1) ? [{ vs: lap - 1, label: 'The lap before' }] : []), ...(best != null && best !== lap - 1 ? [{ vs: best, label: 'The best lap before this one' }] : [])]
  return (
    <Panel title="Change rival" onClose={onClose} className="rp-du-panel">
      {mine.length > 0 && (
        <>
          <h3 className="rp-label">{name} against {name}</h3>
          <div className="rp-du-own">
            {mine.map((m) => (
              <button key={m.vs} type="button" className="rp-btn rp-line" aria-pressed={own && pick.vs === m.vs} onClick={() => onPick({ rival: me, lap, vs: m.vs })}>
                <span>{m.label}</span><b className="rp-mono">Lap {m.vs}</b>
              </button>
            ))}
          </div>
        </>
      )}
      <h3 className="rp-label">On lap {lap}, in race order</h3>
      <ol className="rp-du-list">
        {order.filter((r) => r.code !== me).map((r) => {
          const d = infos.get(r.code)!
          const here = started(engine, r.code, lap, t)
          const other = here ? lap : newestLap(engine, me, r.code, t)
          return (
            <li key={r.code}>
              <button type="button" className="rp-row" disabled={other == null} aria-pressed={pick.rival === r.code} onClick={() => other != null && onPick({ rival: r.code, lap: other, vs: other })}>
                <span className="rp-row-pos">{r.pos}</span><i style={{ background: d.color }} /><b>{r.code}</b>
                <span className="rp-du-rname">{surname(d.name)}</span>
                <span className="rp-du-rlap">{other == null ? 'no lap to compare' : here ? '' : `lap ${other}`}</span>
                {other != null && <Tyre c={engine.lapRow(r.code, other)?.compound ?? null} season={engine.race.season} />}
              </button>
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}

export function LapPanel({ engine, me, t, pick, laps, onPick, onClose }: Props & { laps: number[] }) {
  const own = pick.rival === me
  const infos = useMemo(() => new Map(engine.race.drivers.map((d) => [d.code, d])), [engine])
  const row = (n: number) => engine.lapRow(me, n)
  const grid = (list: number[], on: number, go: (n: number) => void) => (
    <div className="rp-du-laps">
      {list.map((n) => {
        const r = row(n)
        const over = r?.tEnd != null && r.tEnd <= t
        return (
          <button key={n} type="button" className="rp-btn rp-mono" aria-pressed={n === on} onClick={() => go(n)} title={over ? fmtLapTime(r?.timeS) : 'still running'}
            aria-label={`Lap ${n}${over ? `, ${fmtLapTime(r?.timeS)}` : ', still running'}${r?.pitOut || (over && r?.pitIn) ? ', pit stop' : ''}`} data-pit={r?.pitOut || (over && r?.pitIn) || undefined}>{n}</button>
        )
      })}
    </div>
  )
  return (
    <Panel title="Pick a lap" onClose={onClose} className="rp-du-panel">
      {own ? (
        <>
          <h3 className="rp-label">Lap to look at</h3>
          {grid(lapsFor(engine, me, me, t).filter((n) => n > 1), pick.lap, (n) => onPick({ rival: me, lap: n, vs: pick.vs < n ? pick.vs : n - 1 }))}
          <h3 className="rp-label">Against this earlier lap</h3>
          {grid(lapsFor(engine, me, me, t).filter((n) => n < pick.lap), pick.vs, (n) => onPick({ ...pick, vs: n }))}
        </>
      ) : (
        <>
          <p>Laps that {surname(infos.get(me)!.name)} and {surname(infos.get(pick.rival)!.name)} have both started.</p>
          {grid(laps, pick.lap, (n) => onPick({ ...pick, lap: n, vs: n }))}
        </>
      )}
      <p className="rp-fine">Underlined: {surname(infos.get(me)!.name)} was in the pits.</p>
    </Panel>
  )
}
