import { insertTestList } from '../../../backend/test-helpers/index.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test.use({ allowErrorToasts: 'Clipboard writing is denied on the first attempt.' })

test('the owner gets feedback when copying fails and can retry after granting access', async ({
  page,
  context,
}) => {
  const user = await withCleanUser(page)
  const list = await insertTestList({ ownerUserId: user.id, name: 'Trip packing' })
  await navigateTo(page, `/list/${list.id}`)
  const origin = new URL(page.url()).origin
  const copy = page.getByTestId('list-copy-link')

  await context.grantPermissions([], { origin })
  await copy.click()
  await expect(page.getByText('Failed to copy to clipboard', { exact: true })).toBeVisible()
  await expect(page.getByText('Link copied', { exact: true })).toHaveCount(0)

  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
  await copy.click()
  await expect(page.getByText('Link copied', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url())
})
