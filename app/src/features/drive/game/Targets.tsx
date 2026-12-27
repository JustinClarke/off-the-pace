// The three lap times to aim for, and the one to aim for next. Set for this car from the coach's plan: nobody has driven them.
import { fmtLapTime } from '../../replay/core/format'
import { MEDALS, MEDAL_NAME, medalFor, nextTarget, type Medal, type Targets } from '../core/targets'

/** The disc and the word together: the colour never stands alone. */
export function MedalTag({ medal, open }: { medal: Medal; /** Not earned yet: a hollow disc. */ open?: boolean }) {
  return <span className="dr-medal" data-medal={medal} data-open={open || undefined}><i aria-hidden="true" />{MEDAL_NAME[medal]}</span>
}

const secs = (s: number) => `${s.toFixed(3)}\u00a0s`

/** What to find, in words. */
function nextText(t: Targets, bestS: number | null) {
  const n = nextTarget(t, bestS)
  return { ...n, gap: n.gapS == null ? 'Your first target' : n.medal ? `${secs(n.gapS)} to find` : `${+n.gapS.toFixed(3)}\u00a0s under your best` }
}

/** Two short lines, for the panel after a lap and the pause menu. `won` = the medal the last lap has just earned. */
export function TargetLine({ targets, bestS, won = null }: { targets: Targets; bestS: number | null; won?: Medal | null }) {
  const n = nextText(targets, bestS)
  return (
    <div className="dr-target">
      {won && <p className="dr-target-won"><MedalTag medal={won} /> earned</p>}
      <p><span>Next target</span> <b className="rp-mono">{fmtLapTime(n.timeS)}</b></p>
      <p>{n.medal && <MedalTag medal={n.medal} open />}{n.medal && bestS != null && ' · '}{bestS != null && n.gap}</p>
    </div>
  )
}

/** The whole ladder. `otherBestS` = the best lap here with any driving aids. */
export function TargetLadder({ targets, bestS, otherBestS = null }: { targets: Targets; bestS: number | null; otherBestS?: number | null }) {
  const have = medalFor(targets, bestS)
  const other = medalFor(targets, otherBestS)
  const n = nextText(targets, bestS)
  const got = have ? MEDALS.indexOf(have) : -1
  return (
    <section className="dr-ladder" aria-label="Targets for this car">
      <h2 className="rp-display">Targets for this car</h2>
      <ol>
        {MEDALS.map((m, i) => (
          <li key={m} data-earned={i <= got || undefined} data-next={n.medal === m || undefined}>
            <MedalTag medal={m} open={i > got} />
            <b className="rp-mono">{fmtLapTime(targets[m])}</b>
            <small>{i <= got ? 'Earned' : 'Not yet'}</small>
          </li>
        ))}
      </ol>
      <p className="dr-ladder-next"><span>Next target</span><b className="rp-display">{fmtLapTime(n.timeS)}</b><span>{n.medal && <><MedalTag medal={n.medal} open /><br /></>}{n.gap}</span></p>
      {other && other !== have && <p className="dr-fine">{MEDAL_NAME[other]} earned with other driving aids. The targets are the same with any.</p>}
    </section>
  )
}
