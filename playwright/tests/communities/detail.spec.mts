import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import {
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/entities/communities.mts'
import { TEST_USER_ID } from '../../../integration-tests/web/helpers/constants.mts'
import { setTestCommunityMarkdown } from '../../helpers/community-fixtures.mts'

/**
 * Community detail page tests.
 * Tests the community header, navigation tabs, and page structure.
 */

let COMMUNITY_SLUG = ''
let COMMUNITY_NAME = ''

const createCommunityFixture = () => {
  const suffix = randomSuffix()
  return {
    slug: `pw-detail-playwright-${suffix}`,
    name: `PW Detail Playwright ${suffix}`,
  }
}

test.describe('Community Detail Page', () => {
  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const fixture = createCommunityFixture()
    COMMUNITY_NAME = fixture.name
    COMMUNITY_SLUG = fixture.slug

    const community = await insertTestCommunity({
      createdById: TEST_USER_ID,
      name: COMMUNITY_NAME,
      slug: COMMUNITY_SLUG,
    })
    await setTestCommunityMarkdown(community.id, 'A test community for Playwright.')
    await insertTestCommunityMember({
      communityId: community.id,
      role: 'owner',
      userId: TEST_USER_ID,
    })
  })

  test('unauthenticated visitor inspects community header, about, and moderators, navigates across Members, Lists > Topics, and Posts tabs, and opens moderator profile', async ({
    page,
  }) => {
    await navigateTo(page, `/communities/${COMMUNITY_SLUG}`)

    await expect(page.getByRole('heading', { level: 1 })).toContainText(COMMUNITY_NAME)
    await expect(page.getByTestId('community-header-metrics')).toBeVisible()
    await expect(page.getByTestId('community-header-metrics')).toContainText(/member/)
    await expect(page.getByTestId('community-header-metrics')).toContainText(/post/)
    await expect(page.getByTestId('community-about-aside')).toContainText(
      'A test community for Playwright.',
    )
    await expect(page.getByTestId('community-nav-posts')).toHaveAttribute(
      'href',
      `/communities/${COMMUNITY_SLUG}`,
    )
    await expect(page.getByTestId('community-nav-overview')).toBeHidden()
    await expect(page.getByTestId('community-overview')).toBeHidden()
    await expect(page.getByTestId('community-moderators-aside')).toBeVisible()
    await expect(page.getByTestId('community-moderators-aside-user-link').first()).toBeVisible()

    await page.getByTestId('community-nav-members').click()
    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}/members`)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached()
    await expect(page.getByRole('heading', { level: 2, name: /Members/ })).toBeVisible()

    await page.getByTestId('community-nav-posts').click()
    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}`)
    await expect(page.getByTestId('community-overview')).toBeHidden()

    await page.getByTestId('community-nav-lists').click()
    await page.getByTestId('community-nav-lists-topics').click()
    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}/lists/topics`)
    await expect(page.getByTestId('empty-state')).toBeVisible()

    await page.getByTestId('community-moderators-aside-user-link').first().click()
    await expect(page).toHaveURL(/\/user\//)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('nonexistent community renders 404 status page and Home recovery link navigates home', async ({
    page,
  }) => {
    const response = await page.goto('/communities/this-community-does-not-exist-xyz')
    expect(response?.status()).toBe(404)
    await expect(page.getByTestId('status-page-title')).toBeVisible()

    await page.getByTestId('status-page-home-link').click()
    await expect(page).toHaveURL('/')
  })

  test('/posts redirects to community index and navigates to members', async ({ page }) => {
    await navigateTo(page, `/communities/${COMMUNITY_SLUG}/posts`)
    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}`)

    await page.getByTestId('community-nav-members').click()
    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}/members`)
    await expect(page.getByRole('heading', { level: 2, name: /Members/ })).toBeVisible()
  })
})
