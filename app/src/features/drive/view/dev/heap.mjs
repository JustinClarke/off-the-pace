// node heap.mjs <base url> [race id]: bytes made and milliseconds spent per frame, driving, with the coach off, on, and alone.
import { chromium } from '@playwright/test'
import { homedir } from 'node:os'
const [base, race = '2023_16'] = process.argv.slice(2)
const browser = await chromium.launch({
  executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-mac-arm64/chrome-headless-shell`,
  args: ['--use-angle=metal', '--enable-gpu', '--js-flags=--expose-gc', '--enable-precise-memory-info'],
})
const page = await browser.newPage({ viewport: { width: 640, height: 400 } })
await page.goto(`${base}/src/features/drive/view/dev/index.html?race=${race}`)
await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 })
await page.waitForTimeout(2500)
console.log(race, await page.evaluate(() => {
  const d = window.drive, out = {}
  const go = (n) => { for (let i = 0; i < n; i++) { d.actor.step(1 / 60); d.draw(1 / 60) } }
  const measure = (name, fn) => {
    fn(1500); gc()
    const a = performance.memory.usedJSHeapSize, t = performance.now()
    fn(900)
    out[name] = [Math.round((performance.memory.usedJSHeapSize - a) / 900), +((performance.now() - t) / 900).toFixed(3)]
  }
  d.view.setGuide(true)
  for (const l of ['off', 'full', 'off', 'full']) { d.coach(l); measure(l + (out[l] ? 2 : ''), go) }
  measure('coach alone', (n) => { for (let i = 0; i < n; i++) { d.actor.step(1 / 60); d.advice.update(d.actor.car, 1 / 60) } })
  return JSON.stringify(out)
}), '[bytes, ms] per frame')
await browser.close()
