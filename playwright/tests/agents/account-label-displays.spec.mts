import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect, type Locator } from '../../helpers/test.mts'
import { applyFilterMenu, openFilterMenu } from '../../helpers/list-filters.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { openRadixDropdown } from '@vouchington/playwright'

// Seeded by backend/test-helpers/playwright-seed-account-labels.mts: one discussion,
// one comment and one share per account. Every comment and share targets the member's
// discussion, and the viewer follows every author.
const VIEWER_ID = '019d0000-0000-7000-8000-0000000001a2'
const VIEWER_USERNAME = 'pw-label-viewer'
const MEMBER_POST_ID = '019c64e6-f760-7001-a001-000000000001'
const ACCOUNTS = [
  {
    username: 'pw-label-member',
    label: null,
    postId: MEMBER_POST_ID,
    profileTestTitle: 'shows no label on pw-label-member profile, posts, and post detail',
  },
  {
    username: 'jong',
    label: 'Official',
    postId: '019c64e6-f760-7001-a001-000000000002',
    profileTestTitle: 'shows Official on jong profile, posts, and post detail',
  },
  {
    username: 'system',
    label: 'System',
    postId: '019c64e6-f760-7001-a001-000000000003',
    profileTestTitle: 'shows System on system profile, posts, and post detail',
  },
  {
    username: 'test-reviewer',
    label: 'AI Agent',
    postId: '019c64e6-f760-7001-a001-000000000004',
    profileTestTitle: 'shows AI Agent on test-reviewer profile, posts, and post detail',
  },
] as const

// Callers assert a visible anchor inside the same scope first, so a mis-scoped locator cannot
// satisfy the no-badge case for the ordinary member.
async function expectAccountLabel(scope: Locator, username: string, label: string | null) {
  const badge = scope.getByTestId('user-account-badge')
  if (label === null) {
    await expect(badge, `${username} shows no account label`).toHaveCount(0)
    return
  }
  await expect(badge, `${username} shows ${label}`).toHaveText(label)
}

test.describe('Public account labels', () => {
  test('shows the label in the following user list and navigates to profile', async ({ page }) => {
    await navigateTo(page, `/user/${VIEWER_USERNAME}/users/following`)
    for (const { username, label } of ACCOUNTS) {
      const item = page
        .getByTestId('user-list-item')
        .filter({ has: page.getByText(`@${username}`, { exact: true }) })
      await expect(item).toBeVisible()
      await expectAccountLabel(item, username, label)
    }

    const officialLink = page
      .getByTestId('user-list-item')
      .filter({ has: page.getByText('@jong', { exact: true }) })
      .getByRole('link')
    await expect(officialLink).toBeEnabled()
    await officialLink.click()
    await expect(page).toHaveURL(/\/user\/jong$/)
    const profileHeader = page.getByTestId('user-profile-header')
    await expect(profileHeader).toBeVisible()
    await expectAccountLabel(profileHeader, 'jong', 'Official')
  })

  for (const { username, label, postId, profileTestTitle } of ACCOUNTS) {
    test(profileTestTitle, async ({ page }) => {
      await navigateTo(page, `/user/${username}`)
      const profileHeader = page.getByTestId('user-profile-header')
      await expect(profileHeader).toBeVisible()
      await expectAccountLabel(profileHeader, username, label)

      const postsTab = page.getByTestId('user-profile-tab-posts')
      await expect(postsTab).toBeEnabled()
      await postsTab.click()
      const discussionsSubpill = page.getByTestId('user-profile-subpill-discussions')
      await expect(discussionsSubpill).toBeEnabled()
      await discussionsSubpill.click()
      await expect(page).toHaveURL(new RegExp(`/user/${username}/discussions$`))
      await waitForBelowFoldHydration(page)

      await openFilterMenu(page)
      const timeRangeTrigger = page.getByTestId('post-time-range-trigger')
      await expect(timeRangeTrigger).toBeEnabled()
      await openRadixDropdown(timeRangeTrigger)
      const allTimeOption = page.getByTestId('post-time-range-option-all')
      await expect(allTimeOption).toBeAttached()
      await allTimeOption.click()
      await applyFilterMenu(page)
      await expect(page).toHaveURL(`/user/${username}/discussions?time_range=all`)

      const card = page
        .getByTestId('post-card-root')
        .filter({ hasText: `Account label discussion by ${username}` })
      const titleLink = card.getByTestId('post-card-title-link')
      await expect(titleLink).toBeEnabled()
      await expectAccountLabel(card, username, label)

      await titleLink.click()
      await expect(page).toHaveURL(new RegExp(`/discussion/${postId}`))
      const byline = page.getByTestId('post-detail-byline-link')
      await expect(byline).toBeVisible()
      await expect(byline).toHaveAttribute('href', `/user/${username}`)
      await expectAccountLabel(byline.locator('..'), username, label)
    })
  }

  test('shows the label in each comment header', async ({ page }) => {
    await navigateTo(page, '/user/pw-label-member/discussions')

    await openFilterMenu(page)
    const timeRangeTrigger = page.getByTestId('post-time-range-trigger')
    await expect(timeRangeTrigger).toBeEnabled()
    await openRadixDropdown(timeRangeTrigger)
    const allTimeOption = page.getByTestId('post-time-range-option-all')
    await expect(allTimeOption).toBeAttached()
    await allTimeOption.click()
    await applyFilterMenu(page)
    await expect(page).toHaveURL('/user/pw-label-member/discussions?time_range=all')

    const card = page
      .getByTestId('post-card-root')
      .filter({ hasText: 'Account label discussion by pw-label-member' })
    const titleLink = card.getByTestId('post-card-title-link')
    await expect(titleLink).toBeEnabled()
    await titleLink.click()
    await expect(page).toHaveURL(new RegExp(`/discussion/${MEMBER_POST_ID}`))

    for (const { username, label } of ACCOUNTS) {
      const comment = page.getByTestId('comment-node').filter({
        has: page
          .getByTestId('comment-node-content')
          .filter({ hasText: `Account label comment by ${username}` }),
      })
      await expect(comment.getByTestId('comment-node-content')).toBeVisible()
      await expectAccountLabel(comment, username, label)
    }
  })

  test('shows the label in the shared byline for a signed-in recipient', async ({ page }) => {
    await loginAsUser(page, VIEWER_ID)
    await navigateTo(page, '/feed/posts/friends')
    for (const { username, label } of ACCOUNTS) {
      const sharer = page.getByTestId('shared-byline-user-link').filter({ hasText: `@${username}` })
      await expect(sharer).toBeVisible()
      await expectAccountLabel(sharer.locator('..'), username, label)
    }

    await page.getByTestId('shared-byline-user-link').filter({ hasText: '@jong' }).click()
    await expect(page).toHaveURL(/\/user\/jong$/)
    const profileHeader = page.getByTestId('user-profile-header')
    await expect(profileHeader).toBeVisible()
    await expectAccountLabel(profileHeader, 'jong', 'Official')
  })
})
