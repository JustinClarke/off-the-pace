// node shoot.mjs <base url> <out dir> [filter] [race id] [camera, for the generic set] : takes the scripted pictures. Needs the dev server.
import { chromium } from '@playwright/test'
import { homedir } from 'node:os'
import { mkdirSync } from 'node:fs'
import { JOBS } from './jobs.mjs'

const [base, out, filter = '', race = '2023_16', extra = ''] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-mac-arm64/chrome-headless-shell`,
  args: ['--use-angle=metal', '--enable-gpu'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.type(), m.text().slice(0, 600)))
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(`${base}/src/features/drive/view/dev/index.html?race=${race}${extra}`)
await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 })
// Let the fine car model arrive.
await page.waitForTimeout(2500)
for (const [name, fn, arg] of JOBS) {
  if (!new RegExp(filter).test(name)) continue
  const r = await page.evaluate(`(${fn})(window.drive, ${JSON.stringify(arg ?? null)})`)
  await page.screenshot({ path: `${out}/${name}.png` })
  if (r !== undefined && r !== null) console.log(name, JSON.stringify(r))
}
await browser.close()
