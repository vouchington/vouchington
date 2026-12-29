import { expect, test } from '../../helpers/test.mts'
import { navigateTo, storybookBundleHasStory } from '@vouchington/playwright'

type StoryPage = Parameters<typeof navigateTo>[0]

async function openStory(page: StoryPage, id: string) {
  expect(await storybookBundleHasStory(page, id), `Storybook bundle is missing ${id}.`).toBe(true)
  // ast-grep-ignore: playwright-no-query-string-navigation -- Storybook selects isolated story canvases via /storybook/iframe.html?id=<id>&viewMode=story
  await navigateTo(page, `/storybook/iframe.html?id=${id}&viewMode=story`)
}

test.describe('Storybook shared interactive test ids', () => {
  test('an available classifier slot offers a claim without a release action', async ({ page }) => {
    await openStory(page, 'communities-community-classifier-slot-panel--available')
    await expect(page.getByTestId('classifier-slot-claim')).toHaveText('Use a slot')
    await expect(page.getByTestId('classifier-slot-release')).toHaveCount(0)
  })

  test('a paused slot can be released or replaced on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openStory(page, 'communities-community-classifier-slot-panel--paused-after-downgrade')
    const sources = page.getByTestId('classifier-slot-source')
    await expect(sources).toHaveCount(2)
    const move = sources
      .filter({ hasText: 'International Travel Rewards' })
      .getByTestId('classifier-slot-move')
    await expect(move).toHaveAccessibleName(
      'Move slot here from international-travel-rewards-and-credit-cards',
    )
    await expect(move).toBeEnabled()
    await expect(page.getByTestId('classifier-slot-release')).toBeEnabled()
    await expect(page.getByTestId('classifier-slot-claim')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  test('default user and post image controls expose their ids', async ({ page }) => {
    await openStory(page, 'entities-users--links')
    await expect(page.getByTestId('user-link').first()).toBeVisible()

    await openStory(page, 'posts-image-button--lounge-photo')
    await expect(page.getByTestId('post-detail-image-button')).toBeVisible()
  })

  test('community news discussion button opens its dialog', async ({ page }) => {
    await openStory(page, 'news-news-community-discussion-action--discuss-button')
    const discussButton = page.getByTestId('news-community-discussion-action-discuss')
    await expect(discussButton).toBeVisible()
    await discussButton.click()
    await expect(
      page.getByTestId('news-community-discussion-dialog-start-discussion'),
    ).toBeVisible()
  })

  test('empty post lists expose their create and sign-in links', async ({ page }) => {
    await openStory(page, 'posts-post-list-empty-state--can-create')
    await expect(page.getByTestId('post-list-page-create')).toBeVisible()

    await openStory(page, 'posts-post-list-empty-state--sign-in-to-create')
    await expect(page.getByTestId('post-list-page-sign-in')).toBeVisible()
  })

  test('auth steps expose their action buttons', async ({ page }) => {
    await openStory(page, 'auth-login-code-step--ready')
    await expect(page.getByTestId('login-code-step-resend-code')).toBeAttached()

    await openStory(page, 'auth-mfa-step--authenticator-or-passkey')
    await expect(page.getByTestId('mfa-step-continue')).toBeAttached()
  })

  test('asides expose their calls to action', async ({ page }) => {
    await openStory(page, 'entities-asides--all-asides')
    await expect(page.getByTestId('dismissible-cta-aside-action').first()).toBeAttached()
    await expect(page.getByTestId('recommended-topics-aside-content-follow').first()).toBeAttached()
    await expect(
      page.getByTestId('recommended-topics-aside-content-dismiss').first(),
    ).toBeAttached()
  })

  test('follower sharing exposes its controls', async ({ page }) => {
    await openStory(page, 'shared-follower-share-action-buttons--expanded')
    await expect(
      page.getByTestId('follower-share-action-buttons-share-with-followers'),
    ).toBeAttached()
    await expect(page.getByTestId('follower-share-action-buttons-send-to-followers')).toBeAttached()

    await openStory(page, 'shared-follower-send-dialog--selected-followers')
    await expect(page.getByTestId('follower-send-dialog-cancel')).toBeAttached()
    await expect(
      page.getByTestId('follower-send-selected-badges-remove-follower').first(),
    ).toBeAttached()
  })

  test('embed previews expose the open source links', async ({ page }) => {
    await openStory(page, 'shared-embed-preview-card--video-player')
    await expect(page.getByTestId('embed-preview-card-player-open-source')).toBeAttached()

    await openStory(page, 'shared-embed-preview-card--compact')
    await expect(page.getByTestId('embed-preview-card-open-source')).toBeAttached()
  })

  test('paginated lists expose the load more button', async ({ page }) => {
    await openStory(page, 'shared-infinite-scroll--more-available')
    await expect(page.getByTestId('paginated-list-footer-load-more')).toBeAttached()
  })

  test('tag management dialog exposes its trigger and manage link', async ({ page }) => {
    await openStory(page, 'tags-manage-tags-dialog--related-topics')
    await page.getByTestId('manage-tags-dialog-trigger').click()
    await expect(page.getByTestId('manage-tags-dialog-manage-all-tags')).toBeVisible()
  })

  test('landing page and source lists expose their outbound links', async ({ page }) => {
    await openStory(page, 'landing-pages-public-landing-page-topic-group--sapphire-reserve')
    await expect(page.getByTestId('public-landing-page-referral-link').first()).toBeAttached()

    await openStory(page, 'entities-sources--list-page')
    await expect(page.getByTestId('source-list-item-homepage').first()).toBeAttached()
  })

  test('video embed exposes its external link', async ({ page }) => {
    await openStory(page, 'feed-video-embed--external-link')
    await expect(page.getByTestId('video-embed-watch-on-platform')).toBeAttached()
  })

  test('membership status exposes its billing link', async ({ page }) => {
    await openStory(page, 'memberships-membership-status--managed-by-app-store')
    await expect(page.getByTestId('membership-status-manage-billing')).toBeAttached()
  })

  test('referral clicks expose the landing URL', async ({ page }) => {
    await openStory(page, 'my-referral-clicks-page--with-clicks')
    await expect(page.getByTestId('referral-clicks-landing-url').first()).toBeAttached()
  })

  test('community onboarding checklist exposes its go links', async ({ page }) => {
    await openStory(page, 'entities-communities-onboardingchecklist--all-incomplete')
    await expect(page.getByTestId('community-onboarding-checklist-go').first()).toBeAttached()
  })

  test('territorial notice exposes its hosted material link', async ({ page }) => {
    await openStory(page, 'copyright-staff-territorial-notice--undecided-notice')
    await expect(page.getByTestId('copyright-staff-territorial-hosted-use-url')).toBeAttached()
  })

  test('copyright email exposes the original download', async ({ page }) => {
    await openStory(page, 'copyright-email-original-download--available')
    await expect(page.getByTestId('copyright-email-original-download')).toHaveAttribute(
      'download',
      '',
    )
  })

  test('EU notice exposes its hosted material link', async ({ page }) => {
    await openStory(page, 'copyright-eu-notice-detail--with-hosted-material')
    await expect(page.getByTestId('copyright-eu-notice-hosted-use-url').first()).toBeAttached()
  })

  test('selected follower badges expose a remove button', async ({ page }) => {
    await openStory(page, 'shared-follower-send-selected-badges--two-selected')
    await expect(
      page.getByTestId('follower-send-selected-badges-remove-follower').first(),
    ).toBeAttached()
  })

  test('restricted notice exposes its hosted material link', async ({ page }) => {
    await openStory(page, 'copyright-notice-detail--restricted-material')
    await expect(page.getByTestId('copyright-notice-hosted-use-url')).toBeAttached()
  })

  test('repeat infringer account exposes its action button', async ({ page }) => {
    await openStory(page, 'copyright-repeat-infringer-account--operative-incident')
    await expect(page.getByTestId('button').first()).toBeAttached()
  })
})
