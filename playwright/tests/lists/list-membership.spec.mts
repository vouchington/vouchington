import { MOBILE_VIEWPORTS } from '@vouchington/playwright'
import { insertTestList } from '../../../backend/test-helpers/index.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test.use({ viewport: MOBILE_VIEWPORTS['iphone-se'] })

test('the checklist stays open until adds and removals finish', async ({ page }) => {
  const user = await withCleanUser(page)
  const list = await insertTestList({ ownerUserId: user.id, name: 'Train journeys' })
  await navigateTo(page, '/news')
  await page.getByTestId('news-item-show-more-link').first().click()
  const open = async () => {
    await page.getByTestId('rss-feed-item-modal-more-actions-button').click()
    await page.getByTestId('add-to-list-menu-item').click()
  }
  await open()
  const checkbox = page
    .getByTestId('add-to-list-checklist')
    .getByRole('checkbox', { name: list.name })
  const items = `**/api/v1/lists/${list.id}/items/rss-feed-items`
  for (const [adding, path] of [
    [true, items],
    [false, `${items}/*`],
  ] as const) {
    await expect(checkbox).toBeChecked({ checked: !adding })
    const gate = Promise.withResolvers<void>()

    await page.route(
      path,
      async route => {
        await gate.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      await checkbox.click()
      await expect(checkbox).toBeDisabled()
      await page.keyboard.press('Escape')
      await expect(checkbox).toBeVisible()
    } finally {
      gate.resolve()
    }
    await expect(checkbox).toBeChecked({ checked: adding })
    await expect(checkbox).toBeEnabled()
    await page.keyboard.press('Escape')
    await expect(checkbox).toHaveCount(0)
    await open()
    await expect(checkbox).toBeChecked({ checked: adding })
  }
})
