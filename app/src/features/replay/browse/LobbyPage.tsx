// /races/:raceId: whose race do you want to live? The starting grid is the menu.
// The race file holds the result. It is only read by <Result>, and only rendered after the visitor asks.
import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useFavouriteDriver } from '@/state/favouriteDriver'
import { accent, ordinal } from '../core/format'
import type { DriverInfo, Journey, RaceData } from '../core/types'
import { useRace, useRaceIndex } from './data'
import Outline from './Outline'
import {
  canRide, conditions, defaultDriver, gridHint, keepGp, formatDate, formatDuration, gridLayout, journeySeconds, raceTags, resultRows, splitName, watchPath,
} from './races'
import { usePageScroll, useTitle } from './hooks'
import { Message, Tags } from './shell'

const team = (color: string) => ({ '--drv': accent(color) }) as CSSProperties

function Seat({ driver, raceId, place, favourite, onLook }: {
  driver: DriverInfo
  raceId: string
  place: string
  favourite: boolean
  onLook: (d: DriverInfo | null) => void
}) {
  const { first, last } = splitName(driver.name)
  const from = driver.grid === null ? '' : driver.grid === 0 ? ', from the pit lane' : `, from ${ordinal(driver.grid)}`
  const body = (
    <>
      <span className="rp-b-place">{place}</span>
      <span className="rp-b-who">
        <span className="rp-b-first">{first} <i>{driver.team}</i></span>
        <span className="rp-b-last">{last}</span>
      </span>
    </>
  )
  // Says only that there is nothing to show. Why would be a spoiler.
  if (!canRide(driver)) return <span className="rp-b-seat" data-closed style={team(driver.color)}>{body}<span className="rp-b-note">No data</span></span>
  return (
    <Link
      to={watchPath(raceId, { driver: driver.code, view: 'onboard' })}
      className="rp-b-seat"
      style={team(driver.color)}
      data-favourite={favourite || undefined}
      aria-label={`Ride with ${driver.name}, ${driver.team}${from}${favourite ? ', your driver' : ''}`}
      onPointerEnter={() => onLook(driver)}
      onPointerLeave={() => onLook(null)}
      onFocus={() => onLook(driver)}
      onBlur={() => onLook(null)}
    >
      {body}
      {favourite && <span className="rp-b-yours">Your driver</span>}
    </Link>
  )
}

function Grid({ race, favourite, onLook }: { race: RaceData; favourite: string | null; onLook: (d: DriverInfo | null) => void }) {
  const { slots, pitLane, unknown } = useMemo(() => gridLayout(race.drivers), [race])
  const seat = (d: DriverInfo, place: string) => (
    <Seat driver={d} raceId={race.raceId} place={place} favourite={d.code === favourite} onLook={onLook} />
  )
  return (
    <>
      {slots.length > 0 && (
        <ol role="list" className="rp-b-grid">
          {slots.map((d, i) => (
            <li key={d?.code ?? `empty-${i}`} style={{ '--row': Math.floor(i / 2) } as CSSProperties}>
              {d ? seat(d, String(d.grid)) : <span className="rp-b-empty"><span className="rp-b-place">{i + 1}</span>Empty</span>}
            </li>
          ))}
        </ol>
      )}
      {[{ title: 'From the pit lane', list: pitLane }, { title: 'Grid place: no data', list: unknown }].map(({ title, list }) => list.length > 0 && (
        <div key={title} className="rp-b-off-grid">
          <h3>{title}</h3>
          <ul role="list" className="rp-b-grid" data-flat>{list.map((d) => <li key={d.code}>{seat(d, '–')}</li>)}</ul>
        </div>
      ))}
    </>
  )
}

function JourneyCard({ journey, race, onLook }: { journey: Journey; race: RaceData; onLook: (d: DriverInfo | null) => void }) {
  const driver = race.drivers.find((d) => d.code === journey.driver) ?? null
  return (
    <li>
      <Link
        to={watchPath(race.raceId, { driver: driver && canRide(driver) ? driver.code : null, journey: journey.id })}
        className="rp-b-journey"
        style={driver ? team(driver.color) : undefined}
        onPointerEnter={() => onLook(driver)}
        onPointerLeave={() => onLook(null)}
        onFocus={() => onLook(driver)}
        onBlur={() => onLook(null)}
      >
        <span className="rp-b-journey-title">{journey.title}</span>
        <span className="rp-b-journey-hook">{journey.hook}</span>
        <span className="rp-b-journey-meta">
          <b>{formatDuration(journeySeconds(journey))}</b>
          {driver ? `in ${splitName(driver.name).last}’s car` : 'from several cars'}
        </span>
      </Link>
    </li>
  )
}

/** SPOILERS. Nothing of the result is in the page until the button is pressed. */
function Result({ race }: { race: RaceData }) {
  const [shown, setShown] = useState(false)
  return (
    <section className="rp-b-result" aria-labelledby="rp-b-result-h">
      <div>
        <h2 id="rp-b-result-h">{shown ? 'The result' : 'Seen it already?'}</h2>
        {!shown && <p>This shows who won, the full finishing order and who did not finish.</p>}
        <button type="button" className="rp-b-button" aria-expanded={shown} onClick={() => setShown((s) => !s)}>
          {shown ? 'Hide the result' : 'Show the result'}
        </button>
      </div>
      {shown && (
        <ol role="list">
          {resultRows(race.drivers).map((r) => (
            <li key={r.code} style={team(r.color)}>
              <span className="rp-b-place">{r.finish ?? '–'}</span>
              <span className="rp-b-last">{splitName(r.name).last}</span>
              <span className="rp-b-status">{r.status}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function Lobby({ raceId }: { raceId: string }) {
  const index = useRaceIndex()
  const loaded = useRace(raceId)
  const { favourite } = useFavouriteDriver()
  const [look, setLook] = useState<DriverInfo | null>(null)
  const root = useRef<HTMLDivElement>(null)

  const entry = index.state === 'ready' ? index.data.find((r) => r.raceId === raceId) ?? null : null
  const race = loaded.state === 'ready' ? loaded.data : null
  const head = entry ?? race
  const laps = entry?.laps ?? race?.scheduledLaps
  const missing = loaded.state === 'missing' && index.state !== 'loading' && !entry
  const failed = !missing && (loaded.state === 'failed' || (loaded.state === 'missing' && index.state !== 'loading'))
  useTitle(head ? `${head.name} ${head.season}` : 'Race')
  usePageScroll(root, loaded.state !== 'loading')

  const along = race ? defaultDriver(race.drivers, favourite) : null
  const alongName = race?.drivers.find((d) => d.code === along)?.name

  return (
    <div ref={root} className="rp-root rp-b">
      <div className="rp-b-stage">
        {missing && (
          <Message title="No race here" action={<Link className="rp-b-button" to="/races">See every race</Link>}>
            This address does not match a race we can replay.
          </Message>
        )}
        {!missing && (
          <div className="rp-b-lobby" style={look ? team(look.color) : undefined}>
            <header className="rp-b-title">
              <Link to="/races" className="rp-b-back">
                <svg viewBox="0 0 20 20" aria-hidden><path d="M12.5 4.5 7 10l5.5 5.5" /></svg>All races
              </Link>
              {head ? <h1>{keepGp(head.name)} <span>{head.season}</span></h1> : <h1 className="rp-b-wait-title"><span className="sr-only">Loading the race</span></h1>}
              {head && (
                <p className="rp-b-facts rp-b-dots">
                  <span>{formatDate(head.date)}</span>
                  <span>{head.circuit}, {head.country}</span>
                  {laps !== undefined && <span>{laps} laps</span>}
                  {race && conditions(race, entry?.wet ?? null).map((c) => <span key={c}>{c}</span>)}
                  {entry && <Tags tags={raceTags({ ...entry, wet: false })} />}
                </p>
              )}
            </header>

            <div className="rp-b-circuit">
              {entry && <Outline path={entry.outline} weight={1.7} lit={look !== null} />}
              <p aria-hidden data-on={look ? '' : undefined}>{look && <>Ride with <b>{splitName(look.name).last}</b></>}</p>
            </div>

            {along && (
              <Link className="rp-b-along" to={watchPath(raceId, { driver: along, sync: true })}>
                <span className="rp-b-along-title">I am watching the race too</span>
                <span>Runs in step with your video, starting with {alongName}.</span>
              </Link>
            )}

            <section className="rp-b-drivers" aria-labelledby="rp-b-drivers-h">
              <h2 id="rp-b-drivers-h">Whose race do you want to live?</h2>
              {race && <p className="rp-b-hint">{gridHint(race)}</p>}
              {race && <Grid race={race} favourite={favourite} onLook={setLook} />}
              {loaded.state === 'loading' && (
                <div role="status">
                  <span className="sr-only">Loading the grid</span>
                  <div className="rp-b-grid" data-wait aria-hidden>{Array.from({ length: 20 }, (_, i) => <span key={i} />)}</div>
                </div>
              )}
              {failed && (
                <Message title="The grid did not load" action={<button type="button" className="rp-b-button" onClick={loaded.retry}>Try again</button>}>
                  Check your connection, then try again.
                </Message>
              )}
            </section>

            {race && (
              <div className="rp-b-ways">
                {race.journeys.length > 0 && (
                  <section aria-labelledby="rp-b-journeys-h">
                    <h2 id="rp-b-journeys-h">Short on time? Take a journey</h2>
                    <ul role="list" className="rp-b-journeys">
                      {race.journeys.map((j) => <JourneyCard key={j.id} journey={j} race={race} onLook={setLook} />)}
                    </ul>
                  </section>
                )}
                {race.gaps.length > 0 && <p className="rp-b-gaps">{race.gaps.join(' ')}</p>}
              </div>
            )}
            {race && <Result race={race} />}
          </div>
        )}
      </div>
    </div>
  )
}

/** Keyed by race, so a revealed result never carries over to the next one. */
export default function LobbyPage() {
  const { raceId = '' } = useParams()
  return <Lobby key={raceId} raceId={raceId} />
}
