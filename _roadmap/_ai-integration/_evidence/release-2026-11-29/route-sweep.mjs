// Load every route in Fan and Engineer view; record error states and failed requests. Read-only.
// Usage: node route-sweep.mjs <base url of a running preview> <out.json>
import { createRequire } from 'module'
import fs from 'fs'
const APP = new URL('../../../../app', import.meta.url).pathname
const { chromium } = createRequire(APP + '/package.json')('@playwright/test')
const [base, out] = process.argv.slice(2)
const routes = [...fs.readFileSync(APP + '/src/App.tsx', 'utf8').matchAll(/path: '([^']+)', element: (?!<Stub)/g)]
  .map((m) => m[1]).filter((p) => !p.includes(':') && !p.startsWith('/aerodynamics') && p !== '*')
const ERR = /Query failed|This view could not load its data|Something went wrong|Part of this page failed to draw|Failed to load data manifest/
const browser = await chromium.launch()
const results = []
for (const view of ['fan', 'engineer']) {
  for (const route of routes) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await ctx.addInitScript((v) => { try { localStorage.setItem('otp:view-mode', JSON.stringify(v)) } catch {} }, view)
    const page = await ctx.newPage()
    const pageErrors = [], bad = [], consoleErrors = []
    page.on('pageerror', (e) => pageErrors.push(e.message.slice(0, 300)))
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)) })
    page.on('response', (r) => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()) })
    page.on('requestfailed', (r) => { const f = r.failure()?.errorText; if (f !== 'net::ERR_ABORTED') bad.push(f + ' ' + r.url()) })
    let nav = null, loadingLeft = null, errorText = []
    try {
      await page.goto(base + route, { waitUntil: 'networkidle', timeout: 60000 })
    } catch (e) { nav = e.message.split('\n')[0] }
    await page.waitForTimeout(3500)
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
    const body = await page.locator('body').innerText().catch(() => '')
    const lines = body.split('\n')
    lines.forEach((l, i) => { if (ERR.test(l)) errorText.push(lines.slice(i, i + 3).join(' | ').slice(0, 400)) })
    const h1 = await page.locator('h1').first().innerText({ timeout: 2000 }).catch(() => null)
    loadingLeft = await page.locator('.animate-pulse').count().catch(() => null)
    results.push({ view, route, h1, chars: body.length, errorText, pageErrors, bad: [...new Set(bad)], consoleErrors: [...new Set(consoleErrors)], loadingLeft, nav })
    await ctx.close()
  }
}
await browser.close()
fs.writeFileSync(out, JSON.stringify(results, null, 1))
const flagged = results.filter((r) => r.errorText.length || r.pageErrors.length || r.bad.length || r.nav)
console.log(`routes=${routes.length} loads=${results.length} flagged=${flagged.length}`)
for (const r of flagged) console.log(JSON.stringify({ v: r.view, r: r.route, err: r.errorText.slice(0, 2), pe: r.pageErrors.slice(0, 2), bad: r.bad.slice(0, 3), nav: r.nav }))
const quiet = results.filter((r) => !flagged.includes(r) && (r.consoleErrors.length || r.loadingLeft > 0 || !r.h1))
console.log('--- not flagged but console errors / still pulsing / no h1:', quiet.length)
for (const r of quiet) console.log(JSON.stringify({ v: r.view, r: r.route, h1: r.h1, pulse: r.loadingLeft, ce: r.consoleErrors.slice(0, 2) }))
