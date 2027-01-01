import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { SEEDED_ROUTE_SWEEP_DEFAULTS } from '../../helpers/route-sweep/catalog.mts'

// The browser can paint while the HTML for the view toggle, which follows the filters, has not
// arrived. Taking the toggle's part out of the loaded page gives the layout of that paint without
// depending on timing. The measured shift is in list-layout-shift.spec.mts.
for (const [title, path, toggleTestId] of [
  [
    'signed-in /posts filters keep their place before the view toggle arrives',
    '/posts',
    'post-view-toggle-trigger',
  ],
  [
    'signed-in /feed/posts filters keep their place before the view toggle arrives',
    '/feed/posts',
    'post-view-toggle-trigger',
  ],
  [
    'signed-in /news filters keep their place before the view toggle arrives',
    '/news',
    'feed-view-toggle-trigger',
  ],
] as const) {
  test(title, async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, path)
    const toggle = page.getByTestId(toggleTestId)
    const searchInput = page.getByTestId('list-filters-search-input')
    const searchSubmit = page.getByTestId('list-filters-search-submit')
    await expect(toggle).toBeEnabled()
    const inputBefore = await searchInput.boundingBox()
    const submitBefore = await searchSubmit.boundingBox()

    await toggle.evaluate(element => {
      // Drop the whole child of the filter row that holds the toggle, as if it was never parsed.
      let part = element
      while (!part.parentElement!.querySelector('[data-pw="list-filters-search-input"]'))
        part = part.parentElement!
      part.remove()
    })

    await expect(toggle).toHaveCount(0)
    expect(await searchInput.boundingBox()).toStrictEqual(inputBefore)
    expect(await searchSubmit.boundingBox()).toStrictEqual(submitBefore)
  })
}

// The same paint can happen inside the Hacker News group, after its checkbox and before its label.
for (const [title, path, width] of [
  ['signed-in /news filters keep their place before the Hacker News label arrives', '/news', 390],
  ['signed-in /posts filters keep their place before the Hacker News label arrives', '/posts', 390],
  [
    'signed-in wide /posts filters keep their place before the Hacker News label arrives',
    '/posts',
    1280,
  ],
] as const) {
  test(title, async ({ page }) => {
    await withCleanUser(page)
    await page.setViewportSize({ width, height: 844 })
    await navigateTo(page, path)
    const checkbox = page.getByTestId('hacker-news-filter')
    const searchInput = page.getByTestId('list-filters-search-input')
    const label = checkbox.locator('..').getByTestId('label')
    await expect(checkbox).toBeEnabled()
    const checkboxBefore = await checkbox.boundingBox()
    const inputBefore = await searchInput.boundingBox()

    await checkbox.evaluate(element => {
      // Drop everything after the checkbox in its group, as if it was never parsed.
      while (element.nextSibling) element.nextSibling.remove()
    })

    await expect(label).toHaveCount(0)
    expect(await checkbox.boundingBox()).toStrictEqual(checkboxBefore)
    expect(await searchInput.boundingBox()).toStrictEqual(inputBefore)
  })
}

// The same paint can happen before any later control in the row. Writing the page's own HTML into a
// frame, with a paint before each control, reproduces it without depending on timing.
for (const [title, width] of [
  ['signed-in wide /posts filters do not shift when their HTML arrives in parts', 1280],
  ['signed-in phone /posts filters do not shift when their HTML arrives in parts', 390],
] as const) {
  test(title, async ({ page }) => {
    await withCleanUser(page)
    await page.setViewportSize({ width, height: 844 })
    await navigateTo(page, '/posts')
    await expect(page.getByTestId('list-filters-search-submit')).toBeEnabled()

    const controls = [
      'list-filters-search-submit',
      'list-filters-sort-trigger',
      'post-time-range-trigger',
      'hacker-news-filter',
    ]
    const result = await page.evaluate(async testIds => {
      // Without its scripts, only the parser changes the page.
      const html = (await (await fetch(location.href)).text()).replaceAll(
        /<script\b[^>]*>[\s\S]*?<\/script>/g,
        '',
      )
      const frame = document.createElement('iframe')
      frame.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;border:0;z-index:9999'
      document.body.append(frame)
      const view = frame.contentWindow as Window & typeof globalThis
      const painted = () =>
        new Promise<void>(resolve => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        })
      const write = (part: string) => {
        // oxlint-disable-next-line typescript/no-deprecated -- the only way to feed the parser in parts
        view.document.write(part)
      }

      view.document.open()
      let start = 0
      let written = 0
      for (const testId of testIds) {
        const cut = html.lastIndexOf('<', html.indexOf(`data-pw="${testId}"`))
        if (cut <= written) throw new Error(`${testId} is out of order in the page HTML`)
        write(html.slice(written, cut))
        if (written === 0) {
          await Promise.all(
            [...view.document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
              .filter(link => !link.sheet)
              .map(
                link =>
                  new Promise(resolve => {
                    link.addEventListener('load', resolve, { once: true })
                  }),
              ),
          )
          await view.document.fonts.ready
          await painted()
          start = view.performance.now()
        }
        written = cut
        await painted()
      }
      write(html.slice(written))
      view.document.close()
      await painted()
      await painted()
      const observer = new view.PerformanceObserver(() => {})
      observer.observe({ type: 'layout-shift', buffered: true })
      const shifts = observer
        .takeRecords()
        .filter(entry => entry.startTime >= start)
        .map(entry => {
          const { value, sources } = entry as PerformanceEntry & {
            value: number
            sources: { previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[]
          }
          return {
            value,
            sources: sources.map(({ previousRect, currentRect }) => ({
              from: [previousRect.x, previousRect.y],
              to: [currentRect.x, currentRect.y],
            })),
          }
        })
      const visibleAtEnd = testIds.filter(testId =>
        view.document
          .querySelector(`[data-pw="${testId}"]`)
          ?.checkVisibility({ visibilityProperty: true }),
      )
      frame.remove()
      return { shifts, visibleAtEnd }
    }, controls)

    expect(result).toStrictEqual({ shifts: [], visibleAtEnd: controls })
  })
}

for (const [title, path, width, height] of [
  ['wide /news filter controls are all 36px high', '/news', 1280, 36],
  ['phone /news filter controls are all 44px high', '/news', 390, 44],
  ['wide /posts filter controls are all 36px high', '/posts', 1280, 36],
  ['phone /posts filter controls are all 44px high', '/posts', 390, 44],
  ['wide /referral-programs filter controls are all 36px high', '/referral-programs', 1280, 36],
  ['phone /referral-programs filter controls are all 44px high', '/referral-programs', 390, 44],
] as const) {
  test(title, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await navigateTo(page, path)
    await expect(page.getByTestId('list-filters-search-submit')).toBeVisible()

    const heights = await page.evaluate(() => {
      const boxes = [
        '[data-pw="search-input-shell"]:has([data-pw="list-filters-search-input"])',
        '[data-pw="list-filters-search-submit"]',
        '[data-label]:has([data-pw="hacker-news-filter"])',
        '[data-pw="post-time-range-trigger"]',
        '[data-pw="list-filters-sort-trigger"]',
        '[data-pw="post-view-toggle-trigger"]',
        '[data-pw="feed-view-toggle-trigger"]',
      ]
      return boxes
        .flatMap(box => [...document.querySelectorAll(box)])
        .map(element => element.getBoundingClientRect().height)
    })

    // The field, its button and at least one more control.
    expect(heights.length).toBeGreaterThanOrEqual(3)
    expect([...new Set(heights)]).toStrictEqual([height])
  })
}

test('signed-in phone /news puts both on/off filters on one row', async ({ page }) => {
  await withCleanUser(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await navigateTo(page, '/news')
  const unread = await page.getByTestId('unread-filter').boundingBox()
  const hackerNews = await page.getByTestId('hacker-news-filter').boundingBox()
  const toggle = await page.getByTestId('feed-view-toggle-trigger').boundingBox()

  expect(hackerNews!.y).toBe(unread!.y)
  expect(unread!.y).toBeGreaterThan(toggle!.y + toggle!.height)
})

test('phone community news puts the type dropdown after the search', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await navigateTo(page, `/communities/${SEEDED_ROUTE_SWEEP_DEFAULTS.popularCommunitySlug}/news`)
  const submit = await page.getByTestId('list-filters-search-submit').boundingBox()
  const toggle = await page.getByTestId('feed-view-toggle-trigger').boundingBox()
  const dropdown = await page.getByTestId('feed-sub-filter-trigger').boundingBox()

  expect(toggle!.y).toBe(submit!.y)
  expect(dropdown!.y).toBeGreaterThanOrEqual(submit!.y + submit!.height)
})
