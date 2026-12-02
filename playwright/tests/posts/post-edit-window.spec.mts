import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo, randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestPost } from '../../../backend/test-helpers/index.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

test.describe('Post Edit Window', () => {
  test.use({ storageState: AUTH_STATE })

  test('title and content fields are enabled when editing a fresh post', async ({ page }) => {
    const suffix = randomSuffix()
    // Seed a fresh post (within the 1-day edit window)
    const postId = await insertTestPost({
      title: `Edit Window Test Post ${suffix}`,
      slug: `pw-edit-window-${suffix}`,
      createdById: TEST_USER_ID,
      markdown: 'Content for edit window test',
      postType: 'discussion',
    })

    await navigateTo(page, `/discussion/${postId}/edit`)

    const titleInput = page.getByTestId('post-form-title-input')
    const contentTextarea = page.getByTestId('post-form-content-textarea')

    await expect(titleInput).toBeVisible()
    await expect(contentTextarea).toBeVisible()
    await expect(titleInput).toBeEnabled()
    await expect(contentTextarea).toBeEnabled()

    // Verify info message is NOT present for a fresh post
    await expect(page.getByTestId('post-form-content-locked-notice')).toHaveCount(0)
  })
})
