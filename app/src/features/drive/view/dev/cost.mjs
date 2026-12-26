// node cost.mjs <base url> [race id] [coach level]: what each part of the picture costs the graphics chip, averaged over a lap and at the
// dearest places, by leaving the parts out one at a time.
import { chromium } from '@playwright/test'
import { homedir } from 'node:os'
const [base, race = '2023_16', level = ''] = process.argv.slice(2)
const browser = await chromium.launch({
  executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-mac-arm64/chrome-headless-shell`,
  args: ['--use-angle=metal', '--enable-gpu'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
await page.goto(`${base}/src/features/drive/view/dev/index.html?race=${race}`)
await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 })
await page.waitForTimeout(2500)
console.log(race, await page.evaluate((LEVEL) => {
  const d = window.drive, v = d.view, L = d.track.model.length, gl = v.renderer.getContext(), px = new Uint8Array(4)
  const time = (s, n = 7) => {
    d.actor.put(s, d.actor.target(s)); d.draw(1 / 60)
    const t = []
    for (let i = 0; i < n; i++) { const a = performance.now(); d.draw(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - a) }
    return t.sort((a, b) => a - b)[n >> 1]
  }
  // A chip at rest runs slowly: work it for two seconds before believing a number.
  if (d.view.setCoach && LEVEL) { d.view.setGuide(true); d.coach?.(LEVEL) }
  for (const a = performance.now(); performance.now() - a < 2000; ) time(Math.random() * L)
  const all = Array.from({ length: 60 }, (_, i) => (i / 60) * L).map((s) => [time(s), Math.round(s)])
  const top = [...all].sort((a, b) => b[0] - a[0]).slice(0, 4)
  const sorted = all.map((a) => a[0]).sort((a, b) => a - b)
  const out = { mean: all.reduce((a, b) => a + b[0], 0) / 60, p50: sorted[30], p90: sorted[54], top }
  const kids = v.scene.children.filter((o) => o.visible && !o.isLight)
  out.parts = kids.map((o, i) => {
    o.visible = false
    const t = top.reduce((a, [, s]) => a + time(s, 9), 0) / 4
    o.visible = true
    return [i, o.type, o.children.length, (o.material?.fragmentShader ?? '').match(/float (field|wire|farHill|rail|into|lamp)\b|uTime/)?.[0] ?? '', t.toFixed(1)]
  }).sort((a, b) => a[4] - b[4]).slice(0, 7)
  return JSON.stringify(out)
}, level))
await browser.close()
