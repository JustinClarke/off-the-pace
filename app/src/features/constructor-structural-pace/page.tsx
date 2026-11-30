import { useProvenance } from '../../data/provenance'
import { useSearchParams } from 'react-router-dom'
import FeaturePage from '../../ui/layout/FeaturePage'
import RankedTable from '../../ui/charts/RankedTable'
import { ChoiceChips, useIsFan } from '../../ui/fan'
import PaceFanView from './FanView'
import PaceFanNotes from './fanNotes'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { useRaceOptions } from '../shared/useRaceOptions'
import { transform, toCsvRows } from './transform'
import type { PaceMode, ConstructorPaceRow } from './queries'
import './queries'
import { useDropStaleRace } from '../shared/useDropStaleRace'

function fmt(s: number | null) {
  if (s === null || !Number.isFinite(s)) return '—'
  return `${s >= 0 ? '+' : ''}${s.toFixed(3)}s`
}

function paceClass(v: unknown) {
  if (v === null) return 'text-muted'
  const s = v as number
  if (s < -0.3) return 'text-green-400'
  if (s > 0.3) return 'text-red-400'
  return 'text-[rgb(var(--color-text))]'
}

function ciLabel(lo: unknown, hi: unknown) {
  if (lo == null || hi == null) return '—'
  return `[${(lo as number).toFixed(2)}, ${(hi as number).toFixed(2)}]`
}

export default function ConstructorStructuralPacePage() {
  const prov = useProvenance()
  const { season } = useFilters()
  const fan = useIsFan()
  const [searchParams, setSearchParams] = useSearchParams()

  const raceId = searchParams.get('race') ?? ''
  const mode = (searchParams.get('mode') ?? 'race') as PaceMode

  const setParam = (key: string, value: string) =>
    setSearchParams(p => { value ? p.set(key, value) : p.delete(key); return p }, { replace: true })

  useDropStaleRace(season, setSearchParams)

  const { raceOptions, isLoading: racesLoading } = useRaceOptions(season)

  const { data, isLoading, error } = useQuery<ConstructorPaceRow[]>(
    'constructor-structural-pace.data',
    { season, raceId: raceId || null, mode }
  )

  const entries = data ? transform(data, raceId ? 'race' : 'season') : []

  const title = raceId
    ? raceOptions.find(r => r.value === raceId)?.label ?? raceId
    : `${season} Season Average`

  return (
    <FeaturePage
      title="Constructor Structural Pace"
      hook="Model out driver skill, tyre state, and conditions and what's left is an estimate of the car. Ranks every constructor's estimated pace advantage per race or across a season."
      badges={[
        {
          label: 'What It Means',
          content: 'Negative = faster than field average. The number is the lap-time contribution of the chassis alone, after all other factors are modelled out.',
        },
        {
          label: 'Race vs Qualifying',
          content: 'Race pace reflects tyre management ability across a stint. Qualifying pace reflects peak single-lap performance. Teams can rank differently on each metric.',
        },
        {
          label: '95% CI',
          content: 'Race view: width reflects how many clean same-team laps went into the estimate. Season view: width reflects how much the car\'s pace moves from race to race (or the per-race error, if larger) over the k races, using a t interval. Fewer than 3 races: no interval (shown as a dash).',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      fanNotes={<PaceFanNotes />}
      fanEmptyHint="Try the season average, another race or another season."
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion }}
      csvRows={entries.length ? toCsvRows(entries, mode) : undefined}
      csvFilename={`constructor-pace-${season}-${raceId || 'season'}-${mode}.csv`}
      isLoading={isLoading}
      error={error}
      isEmpty={!isLoading && entries.length === 0}
    >
      {/* Controls */}
      <div className="flex flex-wrap gap-4 mb-6 items-end">
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-muted uppercase tracking-wider">Race</label>
          <select
            value={raceId}
            onChange={e => setParam('race', e.target.value)}
            disabled={racesLoading}
            className="bg-surface border border-border rounded px-3 py-1.5 text-sm font-mono
                       text-[rgb(var(--color-text))] focus:outline-none focus:ring-1 focus:ring-accent
                       disabled:opacity-40 cursor-pointer min-w-[200px]"
          >
            <option value="">Season average</option>
            {raceOptions.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        {!fan && (
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-muted uppercase tracking-wider">Mode</label>
          <div className="flex rounded overflow-hidden border border-border text-sm font-mono">
            {(['race', 'qualifying'] as PaceMode[]).map(m => (
              <button
                key={m}
                onClick={() => setParam('mode', m)}
                className={`px-4 py-1.5 capitalize transition-colors ${
                  mode === m
                    ? 'bg-accent text-white'
                    : 'text-muted hover:text-[rgb(var(--color-text))]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        )}
        {fan && (
          <ChoiceChips<PaceMode>
            label="Which pace?"
            value={mode}
            onChange={m => setParam('mode', m)}
            options={[{ value: 'race', label: 'Race' }, { value: 'qualifying', label: 'Qualifying' }]}
          />
        )}
      </div>

      {entries.length > 0 && fan && (
        <PaceFanView entries={entries} mode={mode} season={season} raceLabel={raceId ? title : null} />
      )}

      {entries.length > 0 && !fan && (
        <>
          <p className="text-xs text-muted uppercase tracking-wider font-mono mb-4">
            {title} &middot; {mode} pace
          </p>
          <RankedTable
            rows={entries}
            columns={[
              { key: 'rank', header: '#', align: 'right', render: v => v === null ? '—' : String(v) },
              { key: 'constructor', header: 'Constructor', align: 'left' },
              {
                key: 'pace_s',
                header: 'Pace vs field',
                align: 'right',
                render: v => fmt(v as number | null),
                cellClass: paceClass,
              },
              {
                key: 'ci_low_s',
                header: '95% CI',
                align: 'right',
                render: (v, row) => ciLabel(v, row.ci_high_s),
              },
              { key: 'observations', header: 'Obs', align: 'right' },
              {
                key: 'races',
                header: 'Races (k)',
                align: 'right',
                render: v => (v as number) > 1 ? String(v) : ' ',
              },
            ]}
          />
          {entries.some(e => e.pace_s === null) && (
            <p className="text-xs text-muted mt-2">— = no estimate (too few measured laps); listed last and not ranked.</p>
          )}
          {!raceId && (
            <p className="text-xs text-muted mt-2" title="Races with an estimate (k); races under 10 measured laps are excluded">
              Races (k) = races with an estimate; races under 10 measured laps are excluded. Obs counts only those races.
            </p>
          )}
        </>
      )}
    </FeaturePage>
  )
}
