// node perf.mjs <base url> [race id]: frame times over a lap at 1440x900, dpr 2, the camera over that lap, and ten remounts.
import { chromium } from '@playwright/test'
import { homedir } from 'node:os'
const [base] = process.argv.slice(2)
const browser = await chromium.launch({
  executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-mac-arm64/chrome-headless-shell`,
  args: ['--use-angle=metal', '--enable-gpu', '--js-flags=--expose-gc', '--enable-precise-memory-info'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.type(), m.text().slice(0, 300)))
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(`${base}/src/features/drive/view/dev/index.html?race=${process.argv[3] ?? "2023_16"}`)
await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 })
await page.waitForTimeout(2500)
console.log('path', await page.evaluate(() => {
  const d = window.drive, m = d.track.model
  const wall = (x, z, s) => {
    let best = 1e9, lat = 0, j = 0
    const c = Math.round(s / m.step)
    for (let q = -12; q <= 8; q++) { const i = ((c + q) % m.n + m.n) % m.n; const dd = Math.hypot(m.x[i] - x, m.z[i] - z); if (dd < best) { best = dd; j = i } }
    lat = -(x - m.x[j]) * Math.cos(m.yaw[j]) + (z - m.z[j]) * Math.sin(m.yaw[j])
    return Math.min(m.vergeL[j] + lat, m.vergeR[j] - lat)
  }
  const out = {}
  for (const mode of ['chase', 'far']) {
    d.view.setCamera(mode)
    d.actor.put(0, d.actor.target(0))
    let room = 1e9, low = 1e9, turn = 0, prev = null, cuts = 0, n = 0
    while (d.actor.s < m.length && n++ < 9000) {
      const [f] = d.run(0.016, null, 1 / 60)
      if (f.cut) cuts++
      room = Math.min(room, wall(f.x, f.z, d.actor.s - 7))
      low = Math.min(low, f.y - d.actor.car.y)
      if (prev !== null) turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(f.yaw - prev), Math.cos(f.yaw - prev))) * 60)
      prev = f.yaw
    }
    out[mode] = { room, low, turnRadS: turn, cuts, seconds: n / 60 }
  }
  // Eleven thousand frames were queued without waiting: let them finish before timing anything.
  const gl = d.view.renderer.getContext()
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  return out
}))
await page.waitForTimeout(500)
await page.evaluate(() => { window.drive.view.setCamera('chase'); window.drive.setGap(14); window.drive.view.setGuide(true); window.drive.coach('full') })
console.log('lap', await page.evaluate(() => window.drive.lap(100)))
// How long the graphics chip itself needs: force each frame to finish.
console.log('gpu', await page.evaluate(() => {
  const d = window.drive, gl = d.view.renderer.getContext(), px = new Uint8Array(4), t = []
  for (let i = 0; i < 300; i++) { const a = performance.now(); d.actor.step(1 / 60 * 12); d.draw(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - a) }
  t.sort((a, b) => a - b); return { p50: t[150], p99: t[297], dpr: d.view.stats.dpr }
}))
console.log('heap per frame, bytes', await page.evaluate(() => {
  const d = window.drive; d.actor.follow = false; d.actor.slide = 1; d.actor.speed = 40
  for (let i = 0; i < 300; i++) { d.actor.step(1 / 60); d.draw(1 / 60) }
  gc(); const a = performance.memory.usedJSHeapSize
  for (let i = 0; i < 600; i++) { d.actor.step(1 / 60); d.draw(1 / 60) }
  return (performance.memory.usedJSHeapSize - a) / 600
}))
console.log('remount', await page.evaluate(() => window.drive.remount(10)))
await page.waitForTimeout(1500)
console.log('memory', await page.evaluate(() => { const v = window.drive.view; window.drive.draw(1 / 60); const a = { ...v.memory }; v.dispose(); return { live: a, after: { ...v.memory }, canvases: document.querySelectorAll('canvas').length } }))
await browser.close()
