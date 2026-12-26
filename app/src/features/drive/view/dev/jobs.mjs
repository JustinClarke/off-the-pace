const at = (d, [cam, s, off = 0, gap = null, guide = false]) => {
  d.view.setCamera(cam)
  d.view.setGuide(guide)
  d.setGap(gap)
  d.arrive(s, 200, off)
}
export const JOBS = [
  ['chase-start', at, ['chase', 5790]],
  ['chase-t1', at, ['chase', 600]],
  ['chase-esses', at, ['chase', 1230]],
  ['chase-under', at, ['chase', 2488]],
  ['chase-hairpin-far', at, ['chase', 2790]],
  ['chase-hairpin', at, ['chase', 2895]],
  ['chase-over', at, ['chase', 4890]],
  ['chase-chicane', at, ['chase', 5320]],
  ['far-esses', at, ['far', 1400]],
  ['far-chicane', at, ['far', 5370]],
  ['on-start', at, ['onboard', 5790]],
  ['on-t1', at, ['onboard', 640]],
  ['on-esses', at, ['onboard', 1230]],
  ['on-hairpin', at, ['onboard', 2880]],
  ['on-under', at, ['onboard', 2520]],
  ['far-under', at, ['far', 2549]],
  ['chase-t2', at, ['chase', 790]],
  ['chase-degner', at, ['chase', 2330]],
  ['chase-spoon', at, ['chase', 3790]],
  ['chase-pit', at, ['chase', 5560]],
  ['chase-pitout', at, ['chase', 440]],
  ['chase-verge', at, ['chase', 1700, 8]],
  ['chase-ghost', at, ['chase', 1230, 0, 16]],
  ['chase-ghost-over', at, ['chase', 1230, 0, 2]],
  ['chase-ghost-behind', at, ['chase', 1230, 0, -6]],
  ['on-ghost', at, ['onboard', 500, 0, 12]],
  ['chase-guide', at, ['chase', 2790, 0, null, true]],
  ['chase-slide', (d) => { d.view.setCamera('chase'); d.view.setGuide(false); d.setGap(null); d.slideAt(1130, 0.45) }],
  ['on-slide', (d) => { d.view.setCamera('onboard'); d.slideAt(1130, 0.35) }],
  ['chase-spin', (d) => { d.view.setCamera('chase'); d.spinAt(1130, 0.6, 2.2) }],
  ['chase-slide-long', (d) => { d.view.setCamera('chase'); d.slideAt(1130, -0.5); d.run(0.5, () => { d.actor.slide = 1; d.actor.speed *= 0.99 }) }],
  ['chase-spin-mid', (d) => { d.view.setCamera('chase'); d.spinAt(2100, 1, 2.2); }],
  ['far-spin', (d) => { d.view.setCamera('far'); d.arrive(2100, 160); d.actor.follow = false; const v = d.actor.speed; d.run(1.1, (t) => { d.actor.slip = t * 3; d.actor.slide = 1; d.actor.speed = v * (1 - t * 0.45) }) }],
  ['chase-wall', (d) => {
    d.view.setCamera('chase'); d.setGap(null)
    d.arrive(1000, 100, 0)
    d.actor.follow = false
    // Into the right-hand wall at an angle, then along it to a stop.
    const m = d.track.model, a = d.actor
    d.run(0.55, (t) => { a.speed = 40; a.slip = 0; const i = Math.round(a.s / m.step) % m.n; a.offset = Math.min(m.vergeR[i] - 1 - d.view.line.lat[i], a.offset + 0.4) ; a.car.hit = 0 })
    d.run(0.05, (t) => { a.car.hit = t === 0 ? 12 : 0 })
  }],
  ['chase-wall-stop', (d) => { const a = d.actor; d.run(1.6, () => { a.car.hit = 0; a.speed *= 0.95; a.slip = Math.max(-0.5, a.slip - 0.02) }) ; const h0 = d.view.cam.heading; d.run(1, () => { a.speed = 0 }); const h1 = d.view.cam.heading; d.run(1.5, () => { a.speed = -4 }); return { still: h1 - h0, reversing: d.view.cam.heading - h1 } }],
  ['chase-reset', (d) => { d.actor.put(0, 60); d.actor.offset = 0; const r = d.run(0.05); return { cut: r[0].cut, next: r[1].cut } }],
]
JOBS.push(['chase-pit2', at, ['chase', 5600]], ['chase-pit3', at, ['chase', 5625]], ['onboard-chicane', at, ['onboard', 5385]])
const seq = [0.15, 0.4, 0.7, 1.1]
for (const [i, t] of seq.entries()) {
  JOBS.push([`seq-slide-${i}`, (d, t) => {
    d.view.setCamera('chase'); d.setGap(null); d.arrive(1130, 160); d.actor.follow = false
    // Tail out, then caught.
    d.run(t, (q) => { const k = Math.sin(Math.min(1, q / 1.1) * Math.PI); d.actor.slip = 0.5 * k; d.actor.slide = Math.min(1, k * 1.5) })
  }, t])
  JOBS.push([`seq-esses-${i}`, at, ['chase', 1080 + i * 90]])
}
JOBS.push(['ghost-side', (d) => { d.view.setCamera('chase'); d.setGap(1); d.arrive(400, 200, 3.2) }],
  ['room', (d) => {
    const m = d.track.model, out = []
    for (const [n, v, h] of [['L', m.vergeL, m.halfL], ['R', m.vergeR, m.halfR]])
      for (let i = 0, from = -1; i <= m.n; i++) {
        const tight = i < m.n && v[i] - h[i] < 1.3
        if (tight && from < 0) from = i
        if (!tight && from >= 0) { out.push(`${n} ${Math.round(from * m.step)}-${Math.round(i * m.step)}`); from = -1 }
      }
    return { wallWithin1_3mOfRoad: out, zones: d.view.line.zones.map((z) => [Math.round(z.from), Math.round(z.turnIn), Math.round(z.drop * 3.6)]) }
  }])

// Work on any track: the k-th hardest stop, seen from `back` metres before its turn-in.
const stop = (d, [cam, k, back, gap = null, off = 0, guide = false]) => {
  const z = [...d.view.line.zones].sort((a, b) => b.drop - a.drop)[k]
  d.view.setCamera(cam); d.view.setGuide(guide); d.setGap(gap)
  d.arrive(z.turnIn - back + (z.turnIn < back + 200 ? d.track.model.length : 0), 200, off)
}
for (const cam of ['chase', 'far', 'onboard'])
  for (const [k, back] of [[0, 130], [1, -15], [2, 40], [3, -60]]) JOBS.push([`any-${cam}-${k}`, stop, [cam, k, back]])
JOBS.push(['any-guide', stop, ['chase', 0, 150, null, 0, true]])
for (const cam of ['chase', 'far', 'onboard']) JOBS.push([`any-start-${cam}`, (d, c) => { d.view.setCamera(c); d.view.setGuide(false); d.setGap(null); d.arrive(d.track.model.length - 60, 200) }, cam])
for (const v of ['best', 'faster', 'slower']) for (const t of [0.35, 1.1]) JOBS.push([`flash-${v}-${t}`, (d, [v, t]) => { d.view.setCamera('chase'); d.view.setGuide(false); d.setGap(null); d.flash(v, t) }, [v, t]])
JOBS.push(['flash-onboard', (d) => { d.view.setCamera('onboard'); d.setGap(null); d.flash('best', 0.7) }])
for (const kind of ['self', 'driver']) for (const gap of [1, 7, 14, 40]) for (const cam of ['chase', 'onboard'])
  JOBS.push([`gh-${kind}-${cam}-${gap}`, (d, [kind, gap, cam]) => { d.view.setGhostKind(kind); d.view.setCamera(cam); d.setGap(gap); d.arrive(1230, 200) }, [kind, gap, cam]])
JOBS.push(['gh-none', (d) => { d.view.setCamera('chase'); d.setGap(60); d.arrive(1230, 200); d.setGap(null); d.draw(1 / 60); return { ...d.view.ghostScreen } }])

// The coach. A corner of this lap by kind, a moment in it, the camera, how fast against the plan, and the level.
const lesson = (d, [kind, when, cam, pace = 1, level = 'full', guide = true]) => {
  const L = d.track.model.length, cs = d.advice.plan.corners, w = (x) => ((x % L) + L) % L
  const real = cs.filter((c) => c.brakeFrom !== null)
  // The most speed lost in the least road.
  const v = d.advice.plan.v, hard = (c) => (v[Math.round(c.brakeFrom / d.advice.plan.step) % v.length] ** 2 - c.speed ** 2) / (w(c.apex - c.brakeFrom) + 60)
  const by = [...real].sort((a, b) => hard(b) - hard(a))
  const next = (c) => cs[(cs.indexOf(c) + 1) % cs.length]
  const c = kind === 'heavy' ? by[0] : kind === 'fast' ? [...real].sort((a, b) => b.speed - a.speed)[0]
    : kind === 'chicane' ? [...real].filter((c) => next(c).side !== c.side).sort((a, b) => w(next(a).apex - a.apex) - w(next(b).apex - b.apex))[0] : by[kind]
  const [on, off, turn, apex] = [c.brakeFrom, w(c.apex - c.brakeFrom), w(c.turnIn - c.brakeFrom), 0]
  const s = { far: on - 170, near: on - 55, brake: on + off * 0.25, trail: on + Math.min(off - 4, Math.max(turn, off * 0.7)), apex: c.apex + apex, exit: c.apex + w(c.fullFrom - c.apex) * 0.5, out: c.fullFrom + 5 }[when]
  d.view.setCamera(cam); d.view.setGuide(guide); d.setGap(null); d.coach(level); d.copy(pace)
  d.arrive(s < 260 ? s + L : s, 250)
  const n = d.advice.now, { from, gain, count } = d.view.live
  d.copy(null)
  return [c.label, Math.round(s), Math.round(d.actor.speed * 3.6), n.phase, n.corner?.label, +n.brakeInM.toFixed(0), +n.brake.toFixed(2), +n.over.toFixed(1), '|', +from.toFixed(0), +gain.toFixed(2), +count.toFixed(2)].join(' ')
}
for (const kind of ['heavy', 'fast', 'chicane']) for (const when of ['far', 'near', 'brake', 'trail', 'apex', 'exit', 'out']) for (const cam of ['chase', 'far', 'onboard'])
  JOBS.push([`co-${kind}-${when}-${cam}`, lesson, [kind, when, cam]])
for (const when of ['far', 'near', 'brake']) JOBS.push([`co-quick-${when}`, lesson, ['heavy', when, 'chase', 1.12]], [`co-slow-${when}`, lesson, ['heavy', when, 'chase', 0.7]])
for (const when of ['near', 'brake', 'exit']) JOBS.push([`co-light-${when}`, lesson, ['heavy', when, 'chase', 1, 'light']], [`co-noline-${when}`, lesson, ['heavy', when, 'chase', 1, 'full', false]])
JOBS.push(['co-null', (d) => { d.view.setCamera('chase'); d.view.setGuide(true); d.coach('full'); d.hush(true); const c = d.advice.plan.corners.find((c) => c.brakeFrom > 300); d.arrive(c.brakeFrom - 60, 250); d.hush(false) }])
