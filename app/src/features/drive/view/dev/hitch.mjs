// node hitch.mjs <base url> [race id]: how long a view takes to build, and whether anything stutters the first time it is
// seen while driving: the ghost appearing, changing kind and colour, and all three flourishes.
import { chromium } from '@playwright/test'
import { homedir } from 'node:os'
const [base, race = '2023_16'] = process.argv.slice(2)
const browser = await chromium.launch({
  executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-mac-arm64/chrome-headless-shell`,
  args: ['--use-angle=metal', '--enable-gpu'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.type(), m.text().slice(0, 300)))
await page.goto(`${base}/src/features/drive/view/dev/index.html?race=${race}`)
await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 })
await page.waitForTimeout(2500)
console.log(race, await page.evaluate(async () => {
  const d = window.drive, L = d.track.model.length
  // From just before the line, in real time. Nothing but the plain road has been seen until the first event.
  d.actor.put(L - 200, d.actor.target(L - 200))
  const events = [[1, 'ghost on', () => d.setGap(20)], [2, 'driver', () => d.view.setGhostKind('driver')], [3, 'colour', () => d.view.setGhostColor('#ff8800')],
    [4, 'best', () => d.view.lapFlash('best')], [8, 'faster', () => d.view.lapFlash('faster')], [11, 'slower', () => d.view.lapFlash('slower')], [12, 'coach', () => { d.view.setGuide(true); d.coach('full') }], [13, 'ghost off', () => d.setGap(null)]]
  const slow = []
  await new Promise((done) => {
    let start = 0, last = 0, next = 0
    const frame = (now) => {
      start ||= now
      const t = (now - start) / 1000
      if (last && now - last > 20) slow.push([t.toFixed(2), Math.round(now - last)])
      const dt = last ? (now - last) / 1000 : 1 / 60
      last = now
      if (next < events.length && t > events[next][0]) events[next++][2]()
      d.actor.step(Math.min(dt, 0.1)); d.draw(dt)
      t < 15 ? requestAnimationFrame(frame) : done()
    }
    requestAnimationFrame(frame)
  })
  const a = performance.now()
  d.remount(1)
  const build = performance.now() - a
  await d.view.ready
  const ready = performance.now() - a
  const laps = []
  for (let i = 0; i < 2; i++) { const r = await d.lap(40); laps.push(r.slow) }
  // The same 40 s again, begun elsewhere: does a slow frame belong to a place or to the clock?
  const gl = d.view.renderer.getContext(), px = new Uint8Array(4), g = []
  for (let i = 0; i < 300; i++) { const b = performance.now(); d.actor.step(0.2); d.draw(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); g.push(performance.now() - b) }
  g.sort((x, y) => x - y)
  return JSON.stringify({ slowFrames: slow, build, ready, laps, gpu50: g[150], gpu99: g[297], tris: d.view.stats.triangles })
}))
await browser.close()
