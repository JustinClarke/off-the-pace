// Fan view of the team x circuit page: pick a team, get the answer, then its best and worst tracks as bars.
// The team x circuit heatmap stays Engineer-only. The pick is local state and is never written to the URL.
import { useState } from 'react'
import { FanSection, InfoDisclosure, RankedBars, Takeaway, fmtSeconds, joinNames, plural, teamName, type BarItem } from '../../ui/fan'
import { constructorColor } from '../../ui/compound'
import { possessive, shortCircuit } from '../driver-circuit-affinity/circuitNames'
import type { CircuitInteractionRow } from './queries'
import { MIN_RACES, bestAndWorst, defaultTeam, eventName, gain, repeatedVenue, teamTrackTakeaway, trackLabel } from './fanTakeaway'

export default function CircuitInteractionFanView({ rows }: { rows: CircuitInteractionRow[] }) {
  const [picked, setPicked] = useState('')
  const team = defaultTeam(rows, picked) ?? ''
  const mine = rows.filter((r) => r.constructor_id === team)
  const who = teamName(team)
  const t = teamTrackTakeaway(mine, who)
  const { best, worst } = bestAndWorst(mine)
  const teams = [...new Set(rows.map((r) => r.constructor_id))].sort((a, b) => teamName(a).localeCompare(teamName(b)))
  const top = best[0]
  const bottom = worst[worst.length - 1]
  // Tracks that read the same at two decimals are named together.
  const level = (list: CircuitInteractionRow[], to: CircuitInteractionRow) =>
    joinNames(list.filter((r) => fmtSeconds(gain(r)) === fmtSeconds(gain(to))).map((r) => trackLabel(r, mine)))
  const color = constructorColor(team)

  const items: BarItem[] = [...best, ...worst].map((r) => ({
    id: r.circuit_key,
    label: shortCircuit(r.circuit_name),
    sublabel: repeatedVenue(r, mine) ? `${eventName(r.circuit_key)}, ${plural(r.n_races, 'race')}` : plural(r.n_races, 'race'),
    value: gain(r),
    valueLabel: `${fmtSeconds(gain(r))} ${gain(r) > 0 ? 'quicker' : 'slower'}`,
    tone: gain(r) > 0 ? 'good' : 'bad',
    color,
  }))

  return (
    <div className="flex flex-col gap-6">
      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] font-medium text-muted">Team</span>
        <select
          value={team}
          onChange={(e) => setPicked(e.target.value)}
          className="w-full border border-border bg-surface pr-3 text-[rgb(var(--color-text))] sm:w-80"
        >
          {teams.map((id) => (
            <option key={id} value={id}>{teamName(id)}</option>
          ))}
        </select>
      </label>
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={[
          { label: 'Tracks compared', value: mine.length, hint: `raced ${MIN_RACES} times or more` },
          { label: 'Biggest gain', value: top ? fmtSeconds(gain(top)) : 'none', hint: top ? `a lap quicker than usual, ${level(best, top)}` : 'no track quicker than usual', tone: top ? 'good' : undefined },
          { label: 'Biggest loss', value: bottom ? fmtSeconds(gain(bottom)) : 'none', hint: bottom ? `a lap slower than usual, ${level(worst, bottom)}` : 'no track slower than usual', tone: bottom ? 'bad' : undefined },
        ]}
      />
      {items.length > 0 && (
        <FanSection
          title={`Where ${who} runs above and below its usual form`}
          subtitle="Up to 5 best and 5 worst tracks, in seconds a lap. Bar to the right = quicker there than the team usually is."
        >
          <RankedBars
            key={team}
            items={items}
            label={`${possessive(who)} best and worst tracks`}
            scale="diverging"
            ends={['slower than usual', 'quicker than usual']}
            showRank={false}
          />
        </FanSection>
      )}
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            The model estimates each team's car pace race by race, then asks how that pace at one track compares with the
            team's own average earlier in the same season. A positive result on this page means the team tends to be
            quicker there than usual. It does not say which team is quickest at that track.
          </p>
          <p>
            Each race's figure is built only from the team's earlier visits to the track, a first visit counts as zero,
            and the result is pulled toward zero when visits are few. The bars average those figures across seasons, so
            they lean toward zero and a track with only a few races is a weak estimate.
          </p>
          <p>
            Tracks with fewer than {MIN_RACES} races are left out. Where one venue hosted races under two event names,
            each is listed separately. Teams that changed name are listed under each name. All seasons in the data (2018
            to 2025) are combined, so a car from one era can colour a team's figure.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
