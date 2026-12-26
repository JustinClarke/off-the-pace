// Who to chase: yourself first, a real driver if you like. The same choice on the start screen and in the pause menu.
import { useEffect, useRef } from 'react'
import { fmtLapTime, tyreInfo } from '../../replay/core/format'
import type { Compound } from '../../replay/core/types'
import type { LapBook } from '../core/book'
import type { ChaseMode } from '../core/store'
import type { DriveTrackFile } from '../core/types'

export const SELF_COLOR = '#7fd8ff'

interface ChoiceProps { book: LapBook; file: DriveTrackFile; mode: ChaseMode; driver: string; onPick: (mode: ChaseMode) => void }

export function ChaseChoices({ book, file, mode, driver, onPick }: ChoiceProps) {
  const g = file.ghosts.find((x) => x.driver === driver) ?? file.ghosts[0]
  const none = 'No lap yet'
  const rows: [ChaseMode, string, string, string][] = [
    ['best', 'Your best', book.best ? 'Beat it and the new lap takes over' : 'Set by your first counted lap', book.best ? fmtLapTime(book.best.trace.timeS) : none],
    ['last', 'Last lap', 'Always the counted lap you have just driven', book.last ? fmtLapTime(book.last.trace.timeS) : none],
    ['driver', 'A real driver', mode === 'driver' ? `${g.name}, fastest race lap` : 'Choose from the race', mode === 'driver' ? fmtLapTime(g.timeS) : ''],
  ]
  return (
    <div className="dr-chase" role="radiogroup" aria-label="Who to chase">
      {rows.map(([m, label, note, time]) => (
        <button key={m} type="button" data-nav role="radio" aria-checked={mode === m} onClick={() => onPick(m)}>
          <i /><span><b className="rp-display">{label}</b><small>{note}</small></span><span className="rp-mono" data-none={time === none || undefined}>{time}</span>
        </button>
      ))}
    </div>
  )
}

export function DriverList({ file, driver, onPick }: { file: DriveTrackFile; driver: string; onPick: (code: string) => void }) {
  const list = useRef<HTMLOListElement>(null)
  // Bring the chosen driver into view once, however far down the list they are.
  useEffect(() => { list.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest' }) }, [])
  return (
    <div className="dr-rivals">
      <p className="dr-fine">Fastest race laps. Reconstructed from telemetry: speed and timing are the driver’s own, the line is the same for all.</p>
      <ol ref={list} role="radiogroup" aria-label="Driver">
        {file.ghosts.map((g, i) => {
          const tyre = g.compound ? tyreInfo(g.compound as Compound, file.season) : null
          return (
            <li key={g.driver}>
              <button type="button" data-nav role="radio" aria-checked={driver === g.driver} onClick={() => onPick(g.driver)} style={{ '--c': g.color } as React.CSSProperties}>
                <span className="dr-rank">{i + 1}</span><i /><b className="rp-display">{g.name}</b><small>{g.team}</small>
                {tyre && <span className="rp-tyre" title={tyre.name} style={{ '--tyre': tyre.color } as React.CSSProperties}>{tyre.letter}</span>}
                <span className="rp-mono">{fmtLapTime(g.timeS)}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
