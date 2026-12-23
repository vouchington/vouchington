import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'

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
