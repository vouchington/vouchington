import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { getAsideLocator } from '../../helpers/aside-locator.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { linkTopicHostname } from '../../helpers/link-topic-hostname.mts'
import { insertTestReferralProgram } from '../../helpers/insert-test-referral-program.mts'
import { linkTopicToReferralProgram } from '../../helpers/topic-fixtures.mts'
import { insertTestFediverseInstanceMetadata } from '../../helpers/insert-test-fediverse-instance.mts'
import { createTestUser, insertTestReview } from '../../../backend/test-helpers/index.mts'

async function assertInstanceTabSearchUpdatesUrl(
  page: Page,
  expectedTab: 'posts' | 'reviews' | 'experiences' | 'news',
  query = 'instance-filter-query',
): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`/instance/[^/]+/${expectedTab}$`))
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading).toBeVisible()
  const tab = page.getByTestId(`topic-detail-tab-${expectedTab}`)
  if (expectedTab === 'experiences') {
    await expect(tab).toHaveCount(0)
  } else {
    await expect(tab).toHaveAttribute('aria-current', 'page')
  }
  const search = page.getByTestId('list-filters-search-input')
  await search.scrollIntoViewIfNeeded()
  await waitForBelowFoldHydration(page)
  await expect(search).toBeEnabled()
  await search.pressSequentially(query)
  await search.press('Enter')
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe(query)
  await expect(heading).toBeVisible()
}

test.describe('Instance Detail Routes', () => {
  test.use({ storageState: AUTH_STATE })

  let topicId: string
  let topicSlug: string
  let reviewMatchToken: string
  let matchingReviewTitle: string
  let otherReviewTitle: string
  let referralTopicId: string
  let referralProgram: Awaited<ReturnType<typeof insertTestReferralProgram>>

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    const hostname = `pw-instance-${suffix}.example`
    topicSlug = `instance-detail-${suffix}`
    const topic = await insertTestTopic(hostname, topicSlug, 'fediverse_instance')
    topicId = topic.id
    const hostnameId = await linkTopicHostname(topicId, hostname)
    await insertTestFediverseInstanceMetadata(topicId, hostnameId, {
      software: 'mastodon',
      protocol: 'activitypub',
      version: '4.4.0',
      totalUsers: 1200,
      monthlyActiveUsers: 340,
      openRegistrations: true,
    })

    const reviewer = requireTestValue(await createTestUser(), 'Failed to create reviewer')
    reviewMatchToken = `instmatch${suffix}`
    matchingReviewTitle = `Instance review ${reviewMatchToken}`
    otherReviewTitle = `Instance review other${suffix}`
    await insertTestReview({
      userId: reviewer.id,
      topicRatings: [{ topicId, rating: 4 }],
      title: matchingReviewTitle,
      markdown: `Matching review body ${reviewMatchToken}`,
    })
    await insertTestReview({
      userId: reviewer.id,
      topicRatings: [{ topicId, rating: 3 }],
      title: otherReviewTitle,
      markdown: `Non-matching review body other${suffix}`,
    })

    // Separate topic so setting referral_program_id doesn't change the base
    // route's default-subpage redirect target for the topic above.
    const referralSuffix = randomSuffix()
    const referralHostname = `pw-instance-ref-${referralSuffix}.example`
    const referralTopic = await insertTestTopic(
      referralHostname,
      `instance-detail-ref-${referralSuffix}`,
      'fediverse_instance',
    )
    referralTopicId = referralTopic.id
    await linkTopicHostname(referralTopicId, referralHostname)
    referralProgram = await insertTestReferralProgram(referralSuffix)
    await linkTopicToReferralProgram(referralTopicId, referralProgram.referralProgramTopicId)
  })

  test.beforeEach(async ({ page }) => {
    await setFeatureFlags(page, { fediverse: true })
  })

  test('base route redirects to posts and opens settings about', async ({ page }) => {
    await navigateTo(page, `/instance/${topicId}`)
    await expect(page).toHaveURL(/\/instance\/[^/]+\/posts$/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    const settingsTab = page.getByTestId('topic-detail-tab-settings')
    await expect(settingsTab).toBeEnabled()
    await settingsTab.click()
    await expect(page.getByTestId('settings-tab-about')).toBeVisible()
    await page.getByTestId('settings-tab-about').click()
    await expect(page).toHaveURL(/\/instance\/[^/]+\/settings\/about$/)
    await expect(page.getByTestId('topic-settings-about')).toBeVisible()
  })

  test('slug detail renders public instance metadata and generic actions', async ({ page }) => {
    await navigateTo(page, `/instance/${topicSlug}/posts`)
    await expect(page).toHaveURL(`/instance/${topicSlug}/posts`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    const metadata = page.getByTestId('fediverse-instance-metadata')
    await expect(metadata).toContainText('mastodon 4.4.0')
    await expect(metadata).toContainText('activitypub')
    await expect(metadata).toContainText('1,200')
    await expect(metadata).toContainText('340')
    await expect(metadata).toContainText('Open')
    await expect(metadata).toContainText('Trusted')

    const followButton = page.getByTestId('follow-button')
    await expect(followButton).toBeEnabled()
    const followSaved = page.waitForResponse(
      resp =>
        resp.url().includes(`/api/v1/bookmarks/topic/${topicId}/follow`) &&
        resp.request().method() === 'PUT' &&
        resp.ok(),
    )
    await followButton.click()
    await followSaved
    await expect(followButton).toHaveAttribute('aria-pressed', 'true')

    const muteButton = getAsideLocator(page, 'entity-bookmark-button')
    await expect(muteButton).toBeEnabled()
    const muteSaved = page.waitForResponse(
      resp =>
        resp.url().includes(`/api/v1/bookmarks/topic/${topicId}/mute`) &&
        resp.request().method() === 'PUT' &&
        resp.ok(),
    )
    await muteButton.click()
    await muteSaved
    await expect(muteButton).toHaveAttribute('aria-pressed', 'true')
  })

  test('reviews tab filters reviews by search query', async ({ page }) => {
    await navigateTo(page, `/instance/${topicId}/reviews`)
    const reviewTitles = page.getByTestId('post-card-title-link')
    const matchingReview = reviewTitles.filter({ hasText: matchingReviewTitle })
    const otherReview = reviewTitles.filter({ hasText: otherReviewTitle })
    await expect(matchingReview).toBeVisible()
    await expect(otherReview).toBeVisible()
    await assertInstanceTabSearchUpdatesUrl(page, 'reviews', reviewMatchToken)
    await expect(matchingReview).toBeVisible()
    await expect(otherReview).toHaveCount(0)
  })

  test('the direct empty Experiences route submits search and updates its URL', async ({
    page,
  }) => {
    await navigateTo(page, `/instance/${topicId}/experiences`)
    await assertInstanceTabSearchUpdatesUrl(page, 'experiences')
  })

  test('discussions redirects to posts and submits search query', async ({ page }) => {
    await navigateTo(page, `/instance/${topicId}/discussions`)
    await assertInstanceTabSearchUpdatesUrl(page, 'posts')
  })

  test('latest tab links back to posts via heading link', async ({ page }) => {
    await navigateTo(page, `/instance/${topicId}/latest`)
    await expect(page).toHaveURL(/\/instance\/[^/]+\/latest$/)
    const heading = page.getByRole('heading', { level: 1 })
    await expect(heading).toBeVisible()
    await expect(page.getByTestId('topic-detail-tab-latest')).toHaveAttribute(
      'aria-current',
      'page',
    )
    await heading.getByRole('link').click()
    await expect(page).toHaveURL(/\/instance\/[^/]+\/posts$/)
    await expect(page.getByTestId('topic-detail-tab-posts')).toHaveAttribute('aria-current', 'page')
  })

  test('news tab submits search query and updates URL', async ({ page }) => {
    await navigateTo(page, `/instance/${topicId}/news`)
    await assertInstanceTabSearchUpdatesUrl(page, 'news')
  })

  test('topic tags tab attaches a related topic', async ({ page }) => {
    const suffix = randomSuffix()
    const targetName = `Related instance target ${suffix}`
    await insertTestTopic(targetName, `related-instance-target-${suffix}`, 'topic')
    await navigateTo(page, `/instance/${topicId}/tags/topic`)
    await expect(page).toHaveURL(`/instance/${topicId}/tags/topic`)
    await expect(page.getByTestId('manage-tags-active-heading')).toHaveText('Related Topics')
    const tagInput = page.getByTestId('tag-autocomplete-input-topic')
    await tagInput.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await expect(tagInput).toBeVisible()
    await expect(tagInput).toBeEnabled()
    await tagInput.pressSequentially(targetName)
    await page.getByTestId('tag-autocomplete-item-topic').filter({ hasText: targetName }).click()
    await expect(page.getByTestId('manage-tags-current-section')).toContainText(targetName)
  })

  test('referral-links tab saves an official referral link', async ({ page }) => {
    await navigateTo(page, `/instance/${referralTopicId}/referral-links`)
    await expect(page).toHaveURL(`/instance/${referralTopicId}/referral-links`)
    await expect(page.getByTestId('referral-links-page-heading')).toBeVisible()
    const urlInput = page.getByTestId('official-referral-link-url-input')
    await urlInput.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await expect(urlInput).toBeEnabled()
    await urlInput.pressSequentially(referralProgram.url)
    await page
      .getByTestId('official-referral-link-label-input')
      .pressSequentially('Instance Referral')
    const submitButton = page.getByTestId('official-referral-link-submit')
    await expect(submitButton).toBeEnabled()
    await submitButton.click()
    await expect(page.getByTestId('official-referral-link-delete').first()).toBeVisible()
    await expect(
      page.getByTestId('official-referral-links-table-external-link').first(),
    ).toBeVisible()
  })
})
