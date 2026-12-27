// /drive: which track.
import { useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { fmtLapTime } from '../../replay/core/format'
import { smooth } from '../../replay/browse/races'
import { trackBests } from '../core/store'
import { listedTargets, medalFor } from '../core/targets'
import type { DriveIndex, DriveIndexEntry, InputSource } from '../core/types'
import { MedalTag } from './Targets'
import { useMenu } from './useMenu'

const FIRST = '2023_16'

export const EDGES: Record<DriveIndexEntry['widths'], string> = {
  surveyed: 'Road width measured',
  'part-surveyed': 'Road width partly measured, partly estimated',
  estimated: 'Road width estimated',
}

export function Outline({ path }: { path: string }) {
  const d = useMemo(() => smooth(path), [path])
  return <svg viewBox="-4 -4 108 108" className="dr-outline" aria-hidden="true"><path d={d} /></svg>
}

export default function Picker({ index, input }: { index: DriveIndex; input: InputSource | null }) {
  const go = useNavigate()
  const root = useRef<HTMLElement>(null)
  const start = index.tracks.find((t) => t.raceId === FIRST) ?? index.tracks[0]
  const all = useMemo(() => [...index.tracks].sort((a, b) => a.circuit.localeCompare(b.circuit) || b.season - a.season), [index])
  const mine = useMemo(() => trackBests(), [])
  const medals = useMemo(() => new Map([...mine].flatMap(([id, s]) => { const t = listedTargets(id); const m = t && medalFor(t, s); return m ? [[id, m] as const] : [] })), [mine])
  const open = (id: string) => go(`/drive/${id}`)
  useMenu(root, input, { back: () => go('/races') })
  useEffect(() => { document.title = 'Time trial' }, [])

  return (
    <main className="rp-root dr-page dr-picker" ref={root}>
      <button type="button" className="dr-hero" data-nav data-first onClick={() => open(start.raceId)}>
        <div>
          <h1 className="rp-display">Time trial</h1>
          <p>Drive a real circuit. Set a lap, then beat it.</p>
          <span className="dr-go">Drive {start.circuit}</span>
          <span className="rp-mono dr-sub">{start.name} {start.season}{mine.has(start.raceId) && <> · Your best {fmtLapTime(mine.get(start.raceId))}</>}{medals.has(start.raceId) && <> <MedalTag medal={medals.get(start.raceId)!} /></>}</span>
        </div>
        <Outline path={start.outline} />
      </button>
      <h2 className="rp-display dr-all">All tracks</h2>
      <ul className="dr-tracks">
        {all.map((t) => (
          <li key={t.raceId}>
            <button type="button" data-nav onClick={() => open(t.raceId)}>
              <Outline path={t.outline} />
              <b className="rp-display">{t.circuit}</b>
              <span>{t.name} {t.season}</span>
              <span className="rp-mono">{(t.lengthM / 1000).toFixed(3)} km</span>
              {mine.has(t.raceId) && <span className="dr-mine">Your best <b className="rp-mono">{fmtLapTime(mine.get(t.raceId))}</b>{medals.has(t.raceId) && <> <MedalTag medal={medals.get(t.raceId)!} /></>}</span>}
              {t.widths !== 'surveyed' && <small>{EDGES[t.widths]}</small>}
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}
