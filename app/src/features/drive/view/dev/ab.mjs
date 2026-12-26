// node ab.mjs <base url> [race id]: what the coach's paint costs the graphics chip, and what working out only the ground that
// shows saves. Taken in turns, frame about, so other work on the machine falls on all of them alike.
import { chromium } from '@playwright/test'
import { homedir } from 'node:os'
const [base, race = '2023_16'] = process.argv.slice(2)
const browser = await chromium.launch({
  executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-mac-arm64/chrome-headless-shell`,
  args: ['--use-angle=metal', '--enable-gpu'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
await page.goto(`${base}/src/features/drive/view/dev/index.html?race=${race}`)
await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 })
await page.waitForTimeout(2500)
console.log(race, await page.evaluate(() => {
  const d = window.drive, v = d.view, L = d.track.model.length, gl = v.renderer.getContext(), px = new Uint8Array(4)
  const mesh = v.road.group.children[0], now = mesh.material, all = now.clone()
  all.uniforms = now.uniforms
  all.fragmentShader = now.fragmentShader.replace('if (d < halfW + fl) {', '{').replace('if (d > halfW - fl) {', '{')
  const ways = { before: [all, 'off'], plain: [now, 'off'], coach: [now, 'full'] }
  const t = { before: [], plain: [], coach: [] }
  v.setGuide(true)
  for (let i = 0; i < 90; i++) {
    const s = ((i * 0.618) % 1) * L
    for (const [k, [m, level]] of Object.entries(ways)) {
      mesh.material = m
      d.coach(level)
      d.actor.put(s, d.actor.target(s))
      const g = []
      for (let q = 0; q < 34; q++) {
        const a = performance.now()
        d.draw(1 / 60)
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
        if (q > 24) g.push(performance.now() - a)
      }
      if (i > 9) t[k].push(g.sort((a, b) => a - b)[4])
    }
  }
  const out = {}
  for (const k in t) { t[k].sort((a, b) => a - b); out[k] = [40, 72, 79].map((q) => +t[k][q].toFixed(2)) }
  return JSON.stringify(out)
}), '(p50, p90, worst; ms)')
await browser.close()
