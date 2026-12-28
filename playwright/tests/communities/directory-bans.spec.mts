import { navigateTo, reloadPage, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityBan,
} from '../../../backend/test-helpers/index.mts'

test('a public directory card offers a ban link until the owner lifts the ban', async ({
  page,
  withMonitoredPage,
}) => {
  const slug = `club-${randomSuffix()}`
  const [owner, visitor] = await Promise.all([createTestUser(), createTestUser()])
  const community = await insertTestCommunity({
    createdById: owner.id,
    name: slug,
    slug,
    visibility: 'public',
  })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const ban = await insertTestCommunityBan({
    communityId: community.id,
    userId: visitor.id,
    bannedById: owner.id,
  })
  await loginAsUser(page, visitor.id)
  await navigateTo(page, '/communities')
  await page.getByTestId('list-filters-search-input').fill(slug)
  await page.getByTestId('list-filters-search-submit').click()
  await expect(page).toHaveURL(url => url.searchParams.get('q') === slug)
  const card = page
    .getByTestId('community-card')
    .filter({ has: page.getByTestId(`community-card-link-${slug}`) })
  await expect(card).toBeVisible()
  await waitForBelowFoldHydration(page)
  const link = card.getByTestId('join-button-banned')
  await expect(link).toHaveAttribute('href', '/my/bans')
  await expect(card.getByTestId('community-join-button')).toBeHidden()
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    const result = await apiRequest(other, 'DELETE', `/api/v1/communities/${slug}/bans/${ban.id}`)
    expect(result.ok()).toBe(true)
  })
  await reloadPage(page)
  await expect(card.getByTestId('community-join-button')).toBeVisible()
  await expect(link).toBeHidden()
})
