import { test, expect, type Page } from '@playwright/test'

// The race replay, end to end: pick a race, pick a driver, watch it run. Its data is git-ignored and may not be on the
// CDN, so the test asks the page's own index request and skips when there is nothing behind it.
// Nothing here names a real race or result: whatever the index lists first is used, and its own race file says what must stay hidden.

interface Entry { raceId: string; season: number; name: string }
interface Driver { finish: number | null; status: string; points: number | null; hasTelemetry: boolean }

/** Open the picker and return the races it was given, or say why there are none. */
async function openPicker(page: Page): Promise<Entry[] | string> {
  const isIndex = (url: string) => url.endsWith('/data/replay/index.json')
  const asked = Promise.race([
    page.waitForEvent('response', { predicate: (r) => isIndex(r.url()) }).then(async (r) => {
      if (!r.ok()) return `the replay index answered ${r.status()}`
      // Single-page hosts answer a missing file with index.html and status 200.
      if (r.headers()['content-type']?.includes('text/html')) return 'the replay index is not on this server'
      return ((await r.json()) as { races: Entry[] }).races
    }),
    page.waitForEvent('requestfailed', (r) => isIndex(r.url())).then((r) => `the replay index could not be fetched (${r.failure()?.errorText})`),
  ])
  // Only one of the two events comes. The other must not fail the test when the page closes.
  asked.catch(() => {})
  await page.goto('/races')
  await expect(page.getByRole('heading', { level: 1, name: 'Pick a race' })).toBeVisible()
  return asked
}

/** The grid only: a journey may also be called "Ride with ...". */
const seats = (page: Page) => page.getByRole('region', { name: 'Whose race do you want to live?' }).getByRole('link', { name: /^Ride with / })

const seconds = (clock: string) => {
  const [h, m, s] = clock.replace(/^−/, '').split(':').map(Number)
  return (clock.startsWith('−') ? -1 : 1) * (h * 3600 + m * 60 + s)
}

test('pick a race, pick a driver and watch it, with no result given away', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} ${m.location().url}`) })

  const races = await openPicker(page)
  test.skip(typeof races === 'string', `No replay data: ${String(races)}`)
  const race = (races as Entry[])[0]

  await test.step('the picker holds no results', async () => {
    const fields = new Set((races as Entry[]).flatMap((r) => Object.keys(r)))
    for (const spoiler of ['drivers', 'finish', 'status', 'points', 'winner', 'moments']) expect(fields).not.toContain(spoiler)
    await expect(page.getByRole('main')).not.toContainText(/\bwinner\b|\bwon\b|\bpodium\b/i)
  })

  await test.step('the lobby keeps the result until it is asked for', async () => {
    const file = page.waitForResponse((r) => r.url().endsWith(`/data/replay/${race.raceId}/race.json`))
    await page.getByRole('link', { name: `${race.name} ${race.season}` }).first().click()
    await expect(page.getByRole('heading', { name: 'Whose race do you want to live?' })).toBeVisible()
    const { drivers } = (await (await file).json()) as { drivers: Driver[] }
    await expect(seats(page)).toHaveCount(drivers.filter((d) => d.hasTelemetry).length)
    const statuses = [...new Set(drivers.map((d) => d.status))].filter(Boolean)
    const main = page.getByRole('main')
    const expectShown = async (shown: boolean) => {
      await expect(page.getByRole('heading', { name: 'The result' })).toHaveCount(shown ? 1 : 0)
      for (const s of statuses) expect(await main.getByText(s, { exact: true }).count() > 0, `"${s}" on the page`).toBe(shown)
    }
    await expectShown(false)
    await page.getByRole('button', { name: 'Show the result' }).click()
    await expectShown(true)
    await page.getByRole('button', { name: 'Hide the result' }).click()
    await expectShown(false)
  })

  await test.step('the race runs from the chosen seat', async () => {
    const seat = seats(page).first()
    const driver = /^Ride with ([^,]+)/.exec((await seat.getAttribute('aria-label'))!)![1]
    await seat.click()
    await expect(page).toHaveURL(/\/watch\?.*driver=/)
    await expect(page.getByRole('heading', { level: 1, name: new RegExp(driver) })).toBeAttached()
    const clock = page.getByText(/^−?\d:\d\d:\d\d$/).first()
    const now = async () => seconds(await clock.innerText())
    // It starts by itself.
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
    const began = await now()
    await expect.poll(now).toBeGreaterThan(began)

    const line = page.getByRole('slider', { name: 'Race position' })
    const box = (await line.boundingBox())!
    await line.click({ position: { x: box.width / 2, y: box.height / 2 } })
    await expect.poll(now).toBeGreaterThan(began + 600)
    const middle = await now()
    await expect.poll(now).toBeGreaterThan(middle)
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  })

  expect(errors, errors.join('\n')).toEqual([])
})
