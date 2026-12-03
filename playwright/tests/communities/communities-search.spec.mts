import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestCommunity } from '../../../backend/test-helpers/entities/communities.mts'
import { insertTestCommunityListItem } from '../../../backend/test-helpers/entities/community-list-items.mts'
import { insertTestTopic } from '../../../backend/test-helpers/entities/topics.mts'
import { TEST_USER_ID } from '../../../integration-tests/web/helpers/constants.mts'

/**
 * Communities search with hashtag topic filter tests.
 */

let COMMUNITY_SLUG = ''
let COMMUNITY_NAME = ''
let TOPIC_SLUG = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()
  TOPIC_SLUG = `pw-cs-topic-${suffix}`
  COMMUNITY_SLUG = `pw-cs-community-${suffix}`
  COMMUNITY_NAME = `PW CS Community ${suffix}`

  const topicId = await insertTestTopic({
    name: `PW CS Topic ${suffix}`,
    slug: TOPIC_SLUG,
    createdById: TEST_USER_ID,
  })

  const community = await insertTestCommunity({
    createdById: TEST_USER_ID,
    name: COMMUNITY_NAME,
    slug: COMMUNITY_SLUG,
  })

  await insertTestCommunityListItem({
    communityId: community.id,
    itemType: 'topic',
    entityId: topicId,
  })
})

test.describe('Communities search – hashtag topic filter', () => {
  test('search by #topic updates URL with q=%23 and opens matching community detail', async ({
    page,
  }) => {
    await navigateTo(page, '/communities')
    await expect(page.getByTestId('communities-page-heading')).toBeVisible()
    await waitForBelowFoldHydration(page)

    await page.getByTestId('list-filters-search-input').fill(`#${TOPIC_SLUG}`)
    await page.getByTestId('list-filters-search-submit').click()

    await expect(page).toHaveURL(/q=%23/)
    await expect(page.getByTestId(`community-card-link-${COMMUNITY_SLUG}`)).toBeVisible()

    await page.getByTestId(`community-card-link-${COMMUNITY_SLUG}`).click()
    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(COMMUNITY_NAME)
  })

  test('filter row DOM order, unknown #topic empty state, and clearing search restores results', async ({
    page,
  }) => {
    await navigateTo(page, '/communities')
    await expect(page.getByTestId('communities-page-heading')).toBeVisible()
    await waitForBelowFoldHydration(page)

    const input = page.getByTestId('list-filters-search-input')
    const sortTrigger = page.getByTestId('list-filters-sort-trigger')
    const submitButton = page.getByTestId('list-filters-search-submit')

    await expect(input).toBeVisible()
    await expect(sortTrigger).toBeVisible()
    await expect(submitButton).toBeVisible()

    const controlsInDomOrder = await page.evaluate(() => {
      const controls = [
        document.querySelector('[data-pw="list-filters-search-input"]'),
        document.querySelector('[data-pw="list-filters-sort-trigger"]'),
        document.querySelector('[data-pw="list-filters-search-submit"]'),
      ]
      return controls
        .slice(1)
        .every((control, index) =>
          Boolean(
            controls[index]!.compareDocumentPosition(control!) & Node.DOCUMENT_POSITION_FOLLOWING,
          ),
        )
    })
    expect(controlsInDomOrder).toBe(true)

    await input.fill('#definitely-unknown-topic-xyzzy-pw')
    await submitButton.click()
    await expect(page.getByTestId('empty-state')).toBeVisible()

    await input.clear()
    await submitButton.click()
    await expect(page).toHaveURL('/communities')
    await expect(page.getByTestId('community-card').first()).toBeVisible()
  })
})
