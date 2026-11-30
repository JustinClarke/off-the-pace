// Load every route in Fan and Engineer view against a given site and data base. Read-only.
// Usage: node sweep_release.mjs <site> <expected data base> <expected export date> <out.json>
import { createRequire } from 'module'
import fs from 'fs'
const APP = '/Users/justin/github/off-the-pace/app'
const { chromium } = createRequire(APP + '/package.json')('@playwright/test')
const [site, dataBase, exportDate, out] = process.argv.slice(2)
const routes = [...fs.readFileSync(APP + '/src/App.tsx', 'utf8').matchAll(/path: '([^']+)', element: (?!<Stub)/g)]
  .map((m) => m[1]).filter((p) => !p.includes(':') && !p.startsWith('/aerodynamics') && p !== '*')
const ERR = /Query failed|This view could not load its data|Something went wrong|Part of this page failed to draw|Failed to load data manifest|Could not load|Unexpected token|not valid JSON/
const browser = await chromium.launch()
const results = []
for (const view of ['fan', 'engineer']) {
  // One context per view so the browser cache is shared between routes, as for a real visitor.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript((v) => { try { localStorage.setItem('otp:view-mode', JSON.stringify(v)) } catch {} }, view)
  for (const route of routes) {
    const page = await ctx.newPage()
    const pageErrors = [], bad = [], consoleErrors = [], wrongData = [], assistant = []
    let inflight = 0, quietSince = Date.now(), dataRequests = 0, manifestType = null
    const settle = () => { inflight = Math.max(0, inflight - 1); quietSince = Date.now() }
    page.on('request', (r) => {
      inflight++; quietSince = Date.now()
      const u = r.url()
      if (/\/(data|models)\/[^?]*\.(parquet|json|onnx)(\?|$)/.test(u)) {
        dataRequests++
        if (!u.startsWith(dataBase + '/data/') && !u.startsWith(dataBase + '/models/')) wrongData.push(u)
      }
      if (/workers\.dev|\/v1\/chat|challenges\.cloudflare|localhost:8788/.test(u)) assistant.push(u)
    })
    page.on('requestfinished', settle)
    page.on('requestfailed', (r) => { settle(); const f = r.failure()?.errorText; if (f !== 'net::ERR_ABORTED') bad.push(f + ' ' + r.url()) })
    page.on('pageerror', (e) => pageErrors.push(e.message.slice(0, 300)))
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)) })
    page.on('response', (r) => {
      if (r.status() >= 400) bad.push(r.status() + ' ' + r.url())
      if (r.url().includes('/data/_manifest.json')) manifestType = r.status() + ' ' + (r.headers()['content-type'] ?? '')
    })
    let nav = null
    const started = Date.now()
    try { await page.goto(site + route, { waitUntil: 'load', timeout: 90000 }) } catch (e) { nav = e.message.split('\n')[0] }
    // Settled: nothing in flight for 4 s. A slow connection gets up to 150 s.
    while (Date.now() - started < 150000) {
      await page.waitForTimeout(500)
      if (inflight === 0 && Date.now() - quietSince > 4000) break
    }
    const unsettled = inflight
    const body = await page.locator('body').innerText().catch(() => '')
    const lines = body.split('\n')
    const errorText = []
    lines.forEach((l, i) => { if (ERR.test(l)) errorText.push(lines.slice(i, i + 3).join(' | ').slice(0, 400)) })
    const h1 = await page.locator('h1').first().innerText({ timeout: 2000 }).catch(() => null)
    const note = await page.getByRole('note', { name: 'Data age' }).innerText({ timeout: 2000 }).catch(() => null)
    const main = (await page.locator('main').innerText({ timeout: 2000 }).catch(() => '')).replace(/\s+/g, ' ')
    const loadingText = /Initialising|Loading/i.test(main)
    results.push({ view, route, h1, mainChars: main.length, mainStart: main.slice(0, 300), noteOk: !!note && note.includes(exportDate), note, errorText,
      pageErrors, bad: [...new Set(bad)], consoleErrors: [...new Set(consoleErrors)], wrongData: [...new Set(wrongData)], assistant, dataRequests, manifestType, unsettled, loadingText, nav })
    fs.writeFileSync(out, JSON.stringify(results, null, 1))
    await page.close()
  }
  await ctx.close()
}
await browser.close()
const flagged = results.filter((r) => r.errorText.length || r.pageErrors.length || r.bad.length || r.nav || r.wrongData.length || r.assistant.length || !r.noteOk || r.unsettled)
console.log(`routes=${routes.length} loads=${results.length} flagged=${flagged.length}`)
console.log(`notice with "${exportDate}": ${results.filter((r) => r.noteOk).length}/${results.length}`)
console.log(`data/model requests: ${results.reduce((a, r) => a + r.dataRequests, 0)}, outside ${dataBase}: ${results.reduce((a, r) => a + r.wrongData.length, 0)}, assistant requests: ${results.reduce((a, r) => a + r.assistant.length, 0)}`)
console.log(`manifest responses: ${JSON.stringify([...new Set(results.map((r) => r.manifestType).filter(Boolean))])}`)
for (const r of flagged) console.log(JSON.stringify({ v: r.view, r: r.route, err: r.errorText.slice(0, 2), pe: r.pageErrors.slice(0, 2), bad: r.bad.slice(0, 3), wrong: r.wrongData.slice(0, 2), note: r.noteOk, unsettled: r.unsettled, nav: r.nav }))
console.log('--- not flagged but console errors / loading text / no h1 / short page:')
for (const r of results.filter((x) => !flagged.includes(x) && (x.consoleErrors.length || x.loadingText || !x.h1 || x.mainChars < 80))) console.log(JSON.stringify({ v: r.view, r: r.route, h1: r.h1, chars: r.mainChars, loading: r.loadingText, ce: r.consoleErrors.slice(0, 2), start: r.mainStart.slice(0, 120) }))
for (const r of results.filter((x) => x.route === '/ml/blind-test')) console.log('blind-test', r.view, '|', r.mainStart)
