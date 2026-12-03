import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { getAsideLocator } from '../../helpers/aside-locator.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestTopic } from '../../../backend/test-helpers/entities/topics.mts'
import { insertTestCommunity } from '../../../backend/test-helpers/entities/communities.mts'
import { insertTestCommunityListItem } from '../../../backend/test-helpers/entities/community-list-items.mts'
import { TEST_USER_ID } from '../../../integration-tests/web/helpers/constants.mts'
import { createTopicRevision } from '../../../backend/services/topic-revisions/index.mts'

/**
 * Topic aside tests — TopicCommunitiesAside & TopicDescriptionAside
 */

let topicId: string
let topicSlug: string
let communitySlug: string
let communityName: string
let attributedTopicId: string

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()
  topicSlug = `pw-ta-topic-${suffix}`
  communitySlug = `pw-ta-community-${suffix}`
  communityName = `PW TA Community ${suffix}`

  topicId = await insertTestTopic({
    name: `PW TA Topic ${suffix}`,
    slug: topicSlug,
    createdById: TEST_USER_ID,
  })

  const community = await insertTestCommunity({
    createdById: TEST_USER_ID,
    name: communityName,
    slug: communitySlug,
  })

  await insertTestCommunityListItem({
    communityId: community.id,
    itemType: 'topic',
    entityId: topicId,
  })

  attributedTopicId = await insertTestTopic({
    name: `PW attributed topic ${suffix}`,
    slug: `pw-attributed-topic-${suffix}`,
    createdById: TEST_USER_ID,
  })
  await createTopicRevision(
    attributedTopicId,
    'update',
    { markdown: { before: '', after: 'An attributed summary.' } },
    TEST_USER_ID,
  )
})

test.describe('TopicCommunitiesAside', () => {
  test('clicking the description aside author link navigates to the author profile', async ({
    page,
  }) => {
    await navigateTo(page, `/topic/${attributedTopicId}/posts`)

    const authorLink = getAsideLocator(page, 'topic-description-aside-user-link')
    await expect(authorLink).toBeVisible()
    await authorLink.click()

    await expect(page).toHaveURL(/\/user\/[^/]+/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('clicking a community in the communities aside opens that community', async ({ page }) => {
    await navigateTo(page, `/topic/${topicId}/posts`)

    const aside = getAsideLocator(page, 'topic-communities-aside')
    await expect(aside).toBeVisible()
    await aside.getByRole('link', { name: communityName }).click()

    await expect(page).toHaveURL(new RegExp(`/communities/${communitySlug}`))
    await expect(page.getByRole('heading', { level: 1 })).toContainText(communityName)
  })

  test('clicking See all in communities aside filters /communities by the topic tag', async ({
    page,
  }) => {
    await navigateTo(page, `/topic/${topicId}/posts`)

    const seeAll = getAsideLocator(page, 'topic-communities-aside-see-all')
    await expect(seeAll).toBeVisible()
    await expect(seeAll).toHaveAttribute('href', `/communities?q=%23${topicSlug}`)

    await seeAll.click()
    await expect(page).toHaveURL(`/communities?q=%23${topicSlug}`)
    await expect(
      page.getByTestId('community-card').filter({ hasText: communityName }),
    ).toBeVisible()
  })
})
