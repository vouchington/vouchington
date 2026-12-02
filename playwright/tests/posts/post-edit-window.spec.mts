import { test, expect } from '../../helpers/test.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { loginAsAdmin, loginAsUser } from '../../helpers/auth.mts'
import {
  navigateTo,
  randomSuffix,
  requireTestValue,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'
import { createTestUser, insertTestPost } from '../../../backend/test-helpers/index.mts'

const TWENTY_FIVE_HOURS_MS = 25 * 60 * 60 * 1000

test.describe('Post Edit Window', () => {
  test('author can edit title and body within the 24-hour edit window and changes persist', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const author = requireTestValue(
      await createTestUser({ username: `pw-ew-in-${suffix}` }),
      'Failed to create author',
    )
    const slug = `pw-ew-fresh-${suffix}`
    const postId = await insertTestPost({
      title: `Edit Window Fresh ${suffix}`,
      slug,
      createdById: author.id,
      markdown: 'Original body.',
      postType: 'discussion',
    })

    await loginAsUser(page, author.id)
    await navigateTo(page, `/discussion/${postId}`)
    await waitForBelowFoldHydration(page)

    await page.getByTestId('post-detail-overflow-trigger').click()
    await page.getByTestId('post-edit-button').click()
    await expect(page).toHaveURL(`/discussion/${slug}/edit`)
    await waitForBelowFoldHydration(page)

    await expect(page.getByTestId('post-form-content-locked-notice')).toHaveCount(0)
    const titleInput = page.getByTestId('post-form-title-input')
    const contentTextarea = page.getByTestId('post-form-content-textarea')
    await expect(titleInput).toBeEnabled()
    await expect(contentTextarea).toBeEnabled()

    const updatedTitle = `Updated Title ${suffix}`
    const updatedBody = `Updated body inside window ${suffix}`
    await titleInput.fill(updatedTitle)
    await contentTextarea.fill(updatedBody)

    const patchPromise = page.waitForResponse(
      r =>
        r.request().method() === 'PATCH' && r.url().includes('/api/v1/posts/') && r.status() < 400,
    )
    await page.getByTestId('post-form-submit').click()
    await patchPromise

    await expect(page).toHaveURL(`/discussion/${slug}`)
    await expect(page.getByTestId('post-detail-heading')).toContainText(updatedTitle)
    await expect(page.getByTestId('post-detail-content')).toContainText(updatedBody)

    await page.reload()
    await waitForBelowFoldHydration(page)
    await expect(page.getByTestId('post-detail-heading')).toContainText(updatedTitle)
    await expect(page.getByTestId('post-detail-content')).toContainText(updatedBody)
  })

  test('author past the 24-hour edit window sees content locked, API refuses content PATCH, and non-content settings still save', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const author = requireTestValue(
      await createTestUser({ username: `pw-ew-out-${suffix}` }),
      'Failed to create author',
    )
    const originalTitle = `Edit Window Expired ${suffix}`
    const slug = `pw-ew-expired-${suffix}`
    const postId = await insertTestPost({
      title: originalTitle,
      slug,
      createdById: author.id,
      markdown: 'Original locked body.',
      postType: 'discussion',
      createdAt: new Date(Date.now() - TWENTY_FIVE_HOURS_MS),
    })

    await loginAsUser(page, author.id)
    await navigateTo(page, `/discussion/${postId}/edit`)
    await waitForBelowFoldHydration(page)

    await expect(page.getByTestId('post-form-content-locked-notice')).toBeVisible()
    await expect(page.getByTestId('post-form-title-input')).toBeDisabled()
    await expect(page.getByTestId('post-form-content-textarea')).toBeDisabled()

    const denied = await apiRequest(page, 'PATCH', `/api/v1/posts/${postId}`, {
      title: 'Blocked edit',
      markdown: 'Blocked body',
    })
    expect(denied.status()).toBe(403)
    expect(await denied.json()).toMatchObject({ code: 'POST_CONTENT_EDIT_WINDOW_EXPIRED' })

    await page.getByTestId('post-form-advanced-toggle').click()
    await page.getByTestId('post-form-anonymous-checkbox').click()

    const patchPromise = page.waitForResponse(
      r =>
        r.request().method() === 'PATCH' && r.url().includes('/api/v1/posts/') && r.status() < 400,
    )
    await page.getByTestId('post-form-submit').click()
    await patchPromise

    await expect(page).toHaveURL(`/discussion/${slug}`)
    await expect(page.getByTestId('post-detail-heading')).toContainText(originalTitle)
  })

  test('author past the 24-hour edit window does not see Edit in overflow menu on post detail', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const author = requireTestValue(
      await createTestUser({ username: `pw-ew-menu-${suffix}` }),
      'Failed to create author',
    )
    const postId = await insertTestPost({
      title: `Edit Window Menu ${suffix}`,
      slug: `pw-ew-menu-${suffix}`,
      createdById: author.id,
      markdown: 'Menu check body.',
      postType: 'discussion',
      createdAt: new Date(Date.now() - TWENTY_FIVE_HOURS_MS),
    })

    await loginAsUser(page, author.id)
    await navigateTo(page, `/discussion/${postId}`)
    await waitForBelowFoldHydration(page)

    await page.getByTestId('post-detail-overflow-trigger').click()
    await expect(page.getByTestId('post-delete-trigger')).toBeVisible()
    await expect(page.getByTestId('post-detail-lock-button')).toBeVisible()
    await expect(page.getByTestId('post-edit-button')).toHaveCount(0)
  })

  test('administrator can edit post content after the 24-hour edit window', async ({ page }) => {
    const suffix = randomSuffix()
    const author = requireTestValue(
      await createTestUser({ username: `pw-ew-adm-${suffix}` }),
      'Failed to create author',
    )
    const slug = `pw-ew-admin-${suffix}`
    const postId = await insertTestPost({
      title: `Edit Window Admin ${suffix}`,
      slug,
      createdById: author.id,
      markdown: 'Admin override original body.',
      postType: 'discussion',
      createdAt: new Date(Date.now() - TWENTY_FIVE_HOURS_MS),
    })

    await loginAsAdmin(page)
    await navigateTo(page, `/discussion/${postId}/edit`)
    await waitForBelowFoldHydration(page)

    await expect(page.getByTestId('post-form-content-locked-notice')).toHaveCount(0)
    const titleInput = page.getByTestId('post-form-title-input')
    await expect(titleInput).toBeEnabled()

    const updatedTitle = `Admin Override ${suffix}`
    await titleInput.fill(updatedTitle)

    const patchPromise = page.waitForResponse(
      r =>
        r.request().method() === 'PATCH' && r.url().includes('/api/v1/posts/') && r.status() < 400,
    )
    await page.getByTestId('post-form-submit').click()
    await patchPromise

    await expect(page).toHaveURL(`/discussion/${slug}`)
    await expect(page.getByTestId('post-detail-heading')).toContainText(updatedTitle)
  })
})
