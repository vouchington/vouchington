import { randomSuffix } from '@vouchington/playwright'
import {
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityListItem,
  insertTestTopic,
} from '../../../backend/test-helpers/index.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'

async function openList(page: Page, count: number) {
  const user = await withCleanUser(page)
  const suffix = randomSuffix()
  const slug = `list-conflicts-${suffix}`
  const community = await insertTestCommunity({
    createdById: user.id,
    name: `List conflicts ${suffix}`,
    slug,
  })
  await insertTestCommunityMember({ communityId: community.id, userId: user.id, role: 'owner' })
  for (let i = 0; i < count; i++) {
    const entityId = await insertTestTopic({
      name: `Route ${i} ${suffix}`,
      slug: `route-${i}-${suffix}`,
      createdById: user.id,
    })
    await insertTestCommunityListItem({
      communityId: community.id,
      addedById: user.id,
      itemType: 'topic',
      entityId,
    })
  }
  const path = `/communities/${slug}/lists/topics`
  await navigateTo(page, path)
  return { user, path, suffix }
}

test.describe('Two sessions managing the same topic list', () => {
  test.use({ allowErrorToasts: 'Checks the duplicate add and missing membership messages.' })

  test('a duplicate add and a stale removal both reconcile the visible list', async ({
    page,
    withMonitoredPage,
  }) => {
    const { user, path, suffix } = await openList(page, 0)
    const name = `Hiking ${suffix}`
    await insertTestTopic({ name, slug: `hiking-${suffix}`, createdById: user.id })
    const search = page.getByTestId('community-list-autocomplete-input-topic')
    const choice = page.getByTestId('community-list-autocomplete-item-topic')
    await search.pressSequentially(name)
    await expect(choice).toBeVisible()
    await withMonitoredPage(async other => {
      await loginAsUser(other, user.id)
      await navigateTo(other, path)
      await other.getByTestId('community-list-autocomplete-input-topic').pressSequentially(name)
      await other.getByTestId('community-list-autocomplete-item-topic').click()
      await expect(other.getByTestId('community-list-item-card')).toContainText(name)

      await choice.click()
      await expect(page.getByText('Item already in list', { exact: true })).toBeVisible()
      await expect(page.getByTestId('community-list-item-card')).toHaveText(name)

      await other.getByTestId('community-list-item-remove-button').click()
      await expect(other.getByTestId('empty-state-title')).toBeVisible()
    })
    await page.getByTestId('community-list-item-remove-button').press('Enter')
    await expect(
      page.getByText('This resource is no longer available.', { exact: true }),
    ).toBeVisible()
    await expect(page.getByTestId('empty-state-title')).toBeVisible()
    await expect(page.getByTestId('community-list-item-remove-button')).toHaveCount(0)
  })
})

test('keyboard removal follows a remaining row, then the empty list', async ({ page }) => {
  await openList(page, 3)
  const buttons = page.getByTestId('community-list-item-remove-button')
  const rows = page.getByTestId('relation-row')
  await buttons.first().press('Enter')
  await expect(buttons).toHaveCount(2)
  await expect(rows.first()).toBeFocused()
  await buttons.last().press('Enter')
  await expect(buttons).toHaveCount(1)
  await expect(rows).toBeFocused()
  await buttons.press('Enter')
  await expect(
    page.locator('[data-focus-fallback]').filter({ has: page.getByTestId('empty-state-title') }),
  ).toBeFocused()
})
