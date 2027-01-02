import { expect, test, type Page } from '../../helpers/test.mts'
import { openFilterMenu } from '../../helpers/list-filters.mts'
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

const signedOut = async (_page: Page) => {}

// The same paint can happen before any later control in the row. Writing the page's own HTML into a
// frame, with a paint before each control, reproduces it without depending on timing.
for (const [title, path, width, viewer, filter] of [
  [
    'signed-in wide /posts filters do not shift when their HTML arrives in parts',
    '/posts',
    1280,
    withCleanUser,
    'filter-menu-trigger',
  ],
  [
    'signed-in phone /posts filters do not shift when their HTML arrives in parts',
    '/posts',
    390,
    withCleanUser,
    'filter-menu-trigger',
  ],
  [
    'wide /news filters do not shift when their HTML arrives in parts',
    '/news',
    1280,
    signedOut,
    'hacker-news-filter',
  ],
] as const) {
  test(title, async ({ page }) => {
    await viewer(page)
    await page.setViewportSize({ width, height: 844 })
    await navigateTo(page, path)
    await expect(page.getByTestId('list-filters-search-submit')).toBeEnabled()

    const controls = [filter, 'list-filters-search-submit']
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
          // The frame has a first style before its stylesheets load, so loading them slides the navbar
          // logo into place. A slow frame makes that slide jump far enough to count as a shift.
          await Promise.allSettled(
            view.document
              .getAnimations()
              .filter(animation => animation instanceof view.CSSTransition)
              .map(transition => transition.finished),
          )
          // The last step of the slide is laid out after its transition reports that it finished.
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
        '[data-pw="filter-menu-trigger"]',
        '[data-pw="post-view-toggle-trigger"]',
        '[data-pw="feed-view-toggle-trigger"]',
      ]
      return (
        boxes
          .flatMap(box => [...document.querySelectorAll(box)])
          .map(element => element.getBoundingClientRect().height)
          // A single filter is in the row or in the menu, by width; the other one is hidden.
          .filter(Boolean)
      )
    })

    // The field, its button and at least one more control.
    expect(heights.length).toBeGreaterThanOrEqual(3)
    expect([...new Set(heights)]).toStrictEqual([height])
  })
}

for (const [title, path, width, filter] of [
  [
    'wide signed-in /news keeps one row with the search button after the filters',
    '/news',
    1280,
    'filter-menu-trigger',
  ],
  [
    'phone signed-in /news keeps one row with the search button after the filters',
    '/news',
    390,
    'filter-menu-trigger',
  ],
  [
    'phone signed-in /posts keeps one row with the search button after the filters',
    '/posts',
    390,
    'filter-menu-trigger',
  ],
  [
    'narrow phone signed-in /posts keeps one row with the search button after the filters',
    '/posts',
    320,
    'filter-menu-trigger',
  ],
  [
    'phone signed-in /sources keeps one row with the search button after the filters',
    '/sources',
    390,
    'filter-menu-trigger',
  ],
  [
    'wide community news keeps one row with the search button after the filters',
    `/communities/${SEEDED_ROUTE_SWEEP_DEFAULTS.popularCommunitySlug}/news`,
    1280,
    'filter-menu-trigger',
  ],
] as const) {
  test(title, async ({ page }) => {
    await withCleanUser(page)
    await page.setViewportSize({ width, height: 844 })
    await navigateTo(page, path)
    const field = await page
      .getByTestId('search-input-shell')
      .filter({ has: page.getByTestId('list-filters-search-input') })
      .boundingBox()
    const filters = await page.getByTestId(filter).boundingBox()
    const submit = await page.getByTestId('list-filters-search-submit').boundingBox()

    expect([filters!.y, submit!.y]).toStrictEqual([field!.y, field!.y])
    expect(filters!.x).toBeGreaterThanOrEqual(field!.x + field!.width)
    expect(submit!.x).toBeGreaterThanOrEqual(filters!.x + filters!.width)
    // Room to type: the filters must not squeeze the field away. A 320px phone leaves about 117px.
    expect(field!.width).toBeGreaterThanOrEqual(112)
  })
}

test('the open filter menu fits a 320px phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await navigateTo(page, '/posts')
  await openFilterMenu(page)
  await expect(page.getByTestId('filter-menu-submit')).toBeVisible()
  const menu = await page.getByTestId('filter-menu').boundingBox()
  // Off the screen edges, in line with the page's own margin.
  expect(menu!.x).toBeGreaterThanOrEqual(16)
  expect(menu!.x + menu!.width).toBeLessThanOrEqual(304)
  const heights = await page
    .getByTestId('filter-menu')
    .evaluate(element =>
      [
        ...element.querySelectorAll(
          '[role="combobox"], [data-label], [data-pw="filter-menu-submit"]',
        ),
      ].map(control => control.getBoundingClientRect().height),
    )
  expect(heights).toStrictEqual([44, 44, 44, 44])
})
