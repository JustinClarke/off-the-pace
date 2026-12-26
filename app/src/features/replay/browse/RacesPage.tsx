// /races: pick a race. Every circuit we can replay, by season. Reads index.json only, which holds no results.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom'
import type { RaceIndexEntry } from '../core/types'
import { prefetchRace, useRaceIndex } from './data'
import Outline from './Outline'
import {
  featuredRace, formatDate, formatDuration, groupBySeason, isDense, keepGp, lobbyPath, raceTags, readLast, searchRaces, watchPath,
  type LastWatched, type SeasonGroup,
} from './races'
import { usePageScroll, useTitle } from './hooks'
import { Message, Tags } from './shell'

const prefetchOn = (raceId: string) => ({
  onPointerEnter: () => prefetchRace(raceId),
  onFocus: () => prefetchRace(raceId),
})

function Tile({ race, year, first }: { race: RaceIndexEntry; year: boolean; first: boolean }) {
  return (
    <li className="rp-b-cell">
      {year && <span className="rp-b-rail" aria-hidden>{first && <span>{race.season}</span>}</span>}
      <Link to={lobbyPath(race.raceId)} className="rp-b-tile" {...prefetchOn(race.raceId)}>
        <Outline path={race.outline} />
        <span className="rp-b-tile-name">{race.name}<span className="sr-only"> {race.season}</span></span>
        <span className="rp-b-tile-meta">{race.circuit}</span>
        <span className="rp-b-tile-meta rp-b-dots"><span>{formatDate(race.date, true)}</span><Tags tags={raceTags(race)} /></span>
      </Link>
    </li>
  )
}

/** `flow`: a few races a season share one running wall, with the year on a rail above. Otherwise a block per season. */
function Wall({ groups, flow }: { groups: SeasonGroup[]; flow: boolean }) {
  return (
    <div className="rp-b-wall" data-flow={flow || undefined}>
      {groups.map((g) => (
        <section key={g.season} id={`season-${g.season}`} className="rp-b-season" aria-labelledby={`season-${g.season}-h`}>
          <h2 id={`season-${g.season}-h`} className={flow ? 'sr-only' : 'rp-b-year'}>
            {g.season}
            {!flow && <small>{g.races.length} {g.races.length === 1 ? 'race' : 'races'}</small>}
          </h2>
          <ul role="list" className="rp-b-tiles">
            {g.races.map((r, i) => <Tile key={r.raceId} race={r} year={flow} first={i === 0} />)}
          </ul>
        </section>
      ))}
    </div>
  )
}

function SeasonJump({ groups }: { groups: SeasonGroup[] }) {
  const [active, setActive] = useState(groups[0].season)
  const nav = useRef<HTMLElement>(null)

  useEffect(() => {
    const main = nav.current?.closest('main')
    if (!main) return
    let frame = 0
    const read = () => {
      frame = 0
      const line = (nav.current?.getBoundingClientRect().bottom ?? 0) + 40
      const passed = groups.filter((g) => (document.getElementById(`season-${g.season}`)?.getBoundingClientRect().top ?? Infinity) <= line)
      const atEnd = main.scrollTop + main.clientHeight >= main.scrollHeight - 2 && main.scrollTop > 0
      setActive((atEnd ? groups[groups.length - 1] : passed[passed.length - 1] ?? groups[0]).season)
    }
    const onScroll = () => { frame ||= requestAnimationFrame(read) }
    read()
    main.addEventListener('scroll', onScroll, { passive: true })
    return () => { main.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [groups])

  // Keep the current season in view when the bar itself scrolls (phones).
  useEffect(() => {
    const row = nav.current
    const el = row?.querySelector<HTMLElement>('[aria-current]')
    if (row && el) row.scrollLeft = el.offsetLeft - row.clientWidth / 2 + el.offsetWidth / 2
  }, [active])

  const jump = (season: number) => {
    const section = document.getElementById(`season-${season}`)
    const main = nav.current?.closest('main')
    const bar = nav.current?.closest('.rp-b-bar')
    if (!section || !main || !bar) return
    // Scroll <main> only (scrollIntoView would also move the app shell), and at once: eight seasons is a long way to glide.
    const top = main.scrollTop + section.getBoundingClientRect().top - main.getBoundingClientRect().top - bar.clientHeight
    main.scrollTo({ top })
    section.querySelector<HTMLElement>('a')?.focus({ preventScroll: true })
  }

  return (
    <nav className="rp-b-jump" aria-label="Seasons" ref={nav}>
      {groups.map((g) => (
        <button key={g.season} type="button" onClick={() => jump(g.season)} aria-current={g.season === active ? 'true' : undefined}>
          {g.season}
        </button>
      ))}
    </nav>
  )
}

function Continue({ last, race }: { last: LastWatched; race: RaceIndexEntry }) {
  const lap = Math.min(Math.max(1, Math.round(last.lap)), race.laps)
  return (
    <Link className="rp-b-continue" to={watchPath(race.raceId, { driver: last.driver, t: last.t })}>
      <Outline path={race.outline} weight={4} />
      <span className="rp-b-continue-text">
        <span className="rp-b-label">Continue watching</span>
        <span className="rp-b-continue-name">{race.name} {race.season}</span>
        <span className="rp-b-continue-lap">{last.driver} · lap {lap} of {race.laps}</span>
        <span className="rp-b-progress" aria-hidden><i style={{ width: `${(lap / race.laps) * 100}%` }} /></span>
      </span>
    </Link>
  )
}

function FeaturedRace({ races }: { races: RaceIndexEntry[] }) {
  const pick = featuredRace(races)
  if (!pick) return null
  const { race, rule } = pick
  return (
    <Link to={lobbyPath(race.raceId)} className="rp-b-featured" {...prefetchOn(race.raceId)}>
      <Outline path={race.outline} weight={1.7} />
      <span className="rp-b-featured-text">
        <span className="rp-b-label">Not sure? Start here</span>
        <span className="rp-b-featured-name">{keepGp(race.name)} <span>{race.season}</span></span>
        <span className="rp-b-featured-why">{rule}</span>
        <span className="rp-b-facts">{race.laps} laps · {formatDuration(race.durationS)}</span>
        <span className="rp-b-go">Pick a driver</span>
      </span>
    </Link>
  )
}

function LoadingWall() {
  return (
    <div className="rp-b-loading" role="status">
      <span className="sr-only">Loading the races</span>
      {Array.from({ length: 10 }, (_, i) => <span key={i} aria-hidden><i /><b /><b /></span>)}
    </div>
  )
}

export default function RacesPage() {
  const index = useRaceIndex()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  // The box owns the text and the address follows it: router updates can land late and would drop fast typing.
  const [query, setText] = useState(params.get('q') ?? '')
  const { key } = useLocation()
  const pushed = useNavigationType() === 'PUSH'
  useEffect(() => {
    if (pushed) setText(params.get('q') ?? '')
    // Only when a link leads here again, not on our own address updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [last] = useState(readLast)
  useTitle('Pick a race')
  usePageScroll(root, index.state !== 'loading')

  const races = useMemo(() => (index.state === 'ready' ? index.data : []), [index])
  const all = useMemo(() => groupBySeason(races), [races])
  const found = useMemo(() => searchRaces(races, query), [races, query])
  const groups = useMemo(() => groupBySeason(found), [found])
  const searching = query.trim() !== ''
  const lastRace = last && races.find((r) => r.raceId === last.raceId)

  const setQuery = (q: string) => {
    setText(q)
    setParams(q ? { q } : {}, { replace: true })
    root.current?.closest('main')?.scrollTo({ top: 0 })
  }
  const clear = () => { setQuery(''); input.current?.focus() }
  const openFirst = (e: FormEvent) => {
    e.preventDefault()
    if (searching && groups.length) navigate(lobbyPath(groups[0].races[0].raceId))
  }

  return (
    <div ref={root} className="rp-root rp-b">
      <div className="rp-b-stage">
        <header className="rp-b-hero" data-searching={searching || undefined}>
          <div className="rp-b-intro">
            <h1>Pick a race</h1>
            <p>Then pick a driver, and ride it from their seat. Results stay hidden until you ask.</p>
            {last && lastRace && !searching && <Continue last={last} race={lastRace} />}
          </div>
          {!searching && index.state === 'ready' && <FeaturedRace races={races} />}
          {!searching && index.state === 'loading' && <div className="rp-b-featured-wait" aria-hidden />}
        </header>

        {index.state === 'loading' && <LoadingWall />}

        {(index.state === 'failed' || index.state === 'missing') && (
          <Message title="The races did not load" action={<button type="button" className="rp-b-button" onClick={index.retry}>Try again</button>}>
            Check your connection, then try again.
          </Message>
        )}

        {index.state === 'ready' && races.length === 0 && (
          <Message title="No races yet">There is nothing to replay at the moment.</Message>
        )}

        {races.length > 0 && (
          <>
            <div className="rp-b-bar">
              <form role="search" onSubmit={openFirst}>
                <svg viewBox="0 0 20 20" aria-hidden><circle cx="8.5" cy="8.5" r="5.5" /><path d="M12.8 12.8 17 17" /></svg>
                <input
                  ref={input}
                  type="text"
                  inputMode="search"
                  enterKeyHint="go"
                  autoComplete="off"
                  spellCheck={false}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); clear() } }}
                  aria-label="Search races"
                  placeholder="Race, circuit or year"
                />
                {query && (
                  <button type="button" onClick={clear} aria-label="Clear the search">
                    <svg viewBox="0 0 20 20" aria-hidden><path d="m5 5 10 10M15 5 5 15" /></svg>
                  </button>
                )}
              </form>
              {!searching && all.length > 1 && isDense(all) && <SeasonJump groups={all} />}
              <p className="rp-b-count" data-searching={searching || undefined} aria-live="polite">
                {searching ? `${found.length} of ${races.length} races` : isDense(all) ? '' : `${races.length} ${races.length === 1 ? 'race' : 'races'}`}
              </p>
            </div>
            {found.length > 0
              ? <Wall groups={groups} flow={searching || !isDense(all)} />
              : (
                <Message title={`Nothing matches “${query.trim()}”`} action={<button type="button" className="rp-b-button" onClick={clear}>Show every race</button>}>
                  Try a country, a circuit or a year.
                </Message>
              )}
          </>
        )}
      </div>
    </div>
  )
}
