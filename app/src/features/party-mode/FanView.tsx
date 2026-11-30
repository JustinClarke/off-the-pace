// Fan view of Party Mode: who turns it up on Saturday, a bar per team either side of "no difference", the two paces
// behind each gap on request, then the caveats.
import {
  FanSection, InfoDisclosure, RankedBars, Takeaway, fasterSlower, fmtSeconds, isNum, plural, rankBy, teamName, type BarItem,
} from '../../ui/fan'
import type { ModeLabel, PartyModeEntry } from './transform'
import { partyTakeaway } from './fanTakeaway'

const MODE_WORDS: Record<ModeLabel, string> = { party: 'Party mode', race: 'Race-day team', no_clear_gap: 'No clear gap' }
const MODE_COLOR: Record<ModeLabel, string> = { party: '#a855f7', race: '#f97316', no_clear_gap: '#94a3b8' }

/** A pace against the field in words; negative is faster. */
const vsField = (s: number | null) => {
  if (!isNum(s)) return 'no estimate'
  const words = fasterSlower(s, 2, 'a lap')
  return words === 'level' ? 'level with the field' : `${words} than the field`
}

export default function PartyModeFanView({ entries, where, season }: { entries: PartyModeEntry[]; where: string; season: boolean }) {
  const t = partyTakeaway(entries, where, season)
  const ranked = rankBy(entries, (e) => e.delta_s, 'lower')
  const missing = entries.length - ranked.length
  const count = (m: ModeLabel) => ranked.filter((e) => e.mode === m).length

  const items: BarItem[] = ranked.map((e) => {
    const delta = e.delta_s as number
    const level = Number(delta.toFixed(2)) === 0
    const mode = e.mode ? MODE_WORDS[e.mode] : 'Not enough to judge'
    return {
      id: e.constructor,
      label: teamName(e.constructor),
      sublabel: season && e.races_n != null ? `${mode} · ${plural(e.races_n, 'race')}` : mode,
      value: delta,
      valueLabel: level ? 'level' : `${fmtSeconds(delta)} ${delta < 0 ? 'Saturday' : 'Sunday'}`,
      color: MODE_COLOR[e.mode ?? 'no_clear_gap'],
    }
  })

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        eyebrow="Party mode"
        headline={t.headline}
        detail={t.detail || undefined}
        thin={t.thin}
        estimate
        stats={
          ranked.length
            ? [
                { label: 'Party mode', value: count('party'), hint: 'clearly stronger in qualifying' },
                { label: 'Race-day teams', value: count('race'), hint: 'clearly stronger in the race' },
                { label: 'No clear gap', value: count('no_clear_gap'), hint: 'small, or too uncertain to call' },
              ]
            : undefined
        }
      />
      {ranked.length > 0 && (
        <FanSection
          title="Saturday stars and Sunday teams"
          subtitle="How much stronger each team was against the field on one day than the other, in seconds a lap. Left = better in qualifying, right = better in the race."
        >
          <RankedBars
            items={items}
            label="Teams ranked from best in qualifying to best in the race, compared with each other day"
            scale="diverging"
            ends={['qualifying', 'race']}
            showRank={false}
            initial={12}
          />
          {missing > 0 && (
            <p className="mt-3 text-[13px] text-muted">
              {plural(missing, 'team')} {missing === 1 ? 'is' : 'are'} left out for lack of a race or qualifying estimate.
            </p>
          )}
        </FanSection>
      )}
      {ranked.length > 0 && (
        <InfoDisclosure label="Each team's qualifying and race pace">
          <ul className="flex flex-col gap-3">
            {ranked.map((e) => (
              <li key={e.constructor}>
                <p className="font-semibold text-[rgb(var(--color-text))]">{teamName(e.constructor)}</p>
                <p>Qualifying: {vsField(e.quali_pace_s)}.</p>
                <p>Race: {vsField(e.race_pace_s)}.</p>
              </li>
            ))}
          </ul>
        </InfoDisclosure>
      )}
      <InfoDisclosure label="About these numbers">
        <p>
          A model estimates each team's pace against the field twice, once from qualifying and once from the race. The bar is
          the difference. A team gets a label only when the gap is bigger than 0.15s a lap and its likely range stays on one
          side of zero. &ldquo;No clear gap&rdquo; covers both small real differences and ones too uncertain to call.
        </p>
        <p className="mt-2">
          {season
            ? 'The season view averages the races that have both estimates, and makes no call for a team with fewer than 3 of them.'
            : 'A single race is often too noisy to call, so expect more teams with no clear gap than over a whole season.'}{' '}
          The two sessions use different sets of laps and the same underlying model, so this is not independent proof of how a
          team behaves.
        </p>
      </InfoDisclosure>
    </div>
  )
}
