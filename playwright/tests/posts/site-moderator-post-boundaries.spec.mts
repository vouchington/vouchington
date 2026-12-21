import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { createSiteModeratorUser, loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { createTestUser, insertTestPost } from '../../../backend/test-helpers/index.mts'

let moderatorId: string
let otherPostId: string
let expiredOwnPostId: string
let expiredOwnSlug: string
let expiredOwnTitle: string

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()
  const moderator = await createSiteModeratorUser()
  moderatorId = moderator.id

  const otherAuthor = requireTestValue(
    await createTestUser({ username: `pw-sm-author-${suffix}` }),
    'Failed to create post author',
  )
  const otherPostSlug = `pw-sm-other-${suffix}`
  otherPostId = await insertTestPost({
    title: `SM Other Post ${suffix}`,
    slug: otherPostSlug,
    createdById: otherAuthor.id,
    markdown: 'Post owned by another user.',
    postType: 'discussion',
  })

  expiredOwnTitle = `SM Expired Own ${suffix}`
  expiredOwnSlug = `pw-sm-expired-${suffix}`
  expiredOwnPostId = await insertTestPost({
    title: expiredOwnTitle,
    slug: expiredOwnSlug,
    createdById: moderator.id,
    markdown: 'Expired moderator post.',
    postType: 'discussion',
    createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
  })
})

test.describe('Site Moderator Post Boundaries', () => {
  test("site moderator has no edit, delete, or lock controls on another user's post and keeps regular save", async ({
    page,
  }) => {
    await loginAsUser(page, moderatorId)
    await navigateTo(page, `/discussion/${otherPostId}`)

    await page.getByTestId('post-detail-overflow-trigger').click()
    await expect(page.getByTestId('post-edit-button')).toHaveCount(0)
    await expect(page.getByTestId('post-delete-trigger')).toHaveCount(0)
    await expect(page.getByTestId('post-detail-lock-button')).toHaveCount(0)

    await page.keyboard.press('Escape')

    const saveButton = page.getByTestId('post-save-button')
    await expect(saveButton).toBeVisible()
    const savePromise = page.waitForResponse(
      r => r.url().includes(`/api/v1/bookmarks/post/${otherPostId}/save`) && r.status() < 400,
    )
    await saveButton.click()
    await savePromise
    await expect(saveButton).toHaveAttribute('aria-pressed', 'true')
  })

  // Guarded routes expose no UI links or controls to a site moderator; each test
  // opens the URL directly to verify the route guard redirects and keeps @smoke
  // (separate tests satisfy playwright-no-mid-test-navigation; denied users have nothing to click).
  test(
    "site moderator is redirected away from another user's post edit page",
    { tag: '@smoke' },
    async ({ page }) => {
      await loginAsUser(page, moderatorId)
      await navigateTo(page, `/discussion/${otherPostId}/edit`)

      await expect(page).toHaveURL(`/discussion/${otherPostId}`)
      await expect(page.getByTestId('post-detail-heading')).toBeVisible()
      await expect(page.getByTestId('post-form')).toHaveCount(0)
      await expect(page.getByTestId('post-archive-button')).toHaveCount(0)
    },
  )

  test(
    'site moderator is redirected away from admin-only article creation',
    { tag: '@smoke' },
    async ({ page }) => {
      await loginAsUser(page, moderatorId)
      await navigateTo(page, '/articles/create')

      await expect(page).not.toHaveURL(/\/articles\/create/)
      await expect(page.getByTestId('feed-title-dropdown-trigger')).toBeVisible()
      await expect(page.getByTestId('post-form')).toHaveCount(0)
    },
  )

  test(
    'site moderator is redirected away from admin-only blog post creation',
    { tag: '@smoke' },
    async ({ page }) => {
      await loginAsUser(page, moderatorId)
      await navigateTo(page, '/blog/create')

      await expect(page).not.toHaveURL(/\/blog\/create/)
      await expect(page.getByTestId('feed-title-dropdown-trigger')).toBeVisible()
      await expect(page.getByTestId('post-form')).toHaveCount(0)
    },
  )

  test('site moderator can open the site review queue', { tag: '@smoke' }, async ({ page }) => {
    await loginAsUser(page, moderatorId)
    await navigateTo(page, '/posts/review-queue')

    await expect(page).toHaveURL(/\/posts\/review-queue/)
    await expect(page.getByTestId('review-queue-heading')).toBeVisible()
  })

  test('site moderator is bound by the 24-hour content edit window on own posts', async ({
    page,
  }) => {
    await loginAsUser(page, moderatorId)
    await navigateTo(page, `/discussion/${expiredOwnPostId}/edit`)

    await expect(page.getByTestId('post-form-content-locked-notice')).toBeVisible()
    await expect(page.getByTestId('post-form-title-input')).toBeDisabled()
    await expect(page.getByTestId('post-form-content-textarea')).toBeDisabled()

    await page.getByTestId('post-form-advanced-toggle').click()
    await page.getByTestId('post-form-anonymous-checkbox').click()

    const patchPromise = page.waitForResponse(
      r =>
        r.request().method() === 'PATCH' && r.url().includes('/api/v1/posts/') && r.status() < 400,
    )
    await page.getByTestId('post-form-submit').click()
    await patchPromise

    await expect(page).toHaveURL(`/discussion/${expiredOwnSlug}`)
    await expect(page.getByTestId('post-detail-heading')).toContainText(expiredOwnTitle)
  })
})
