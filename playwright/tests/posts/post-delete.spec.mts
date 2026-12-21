import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsTestUser } from '../../helpers/auth.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestPost } from '../../../backend/test-helpers/index.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

test.describe('Post Delete', () => {
  test('signed-in owner can open delete dialog, confirm, and is redirected away', async ({
    page,
  }) => {
    const deleteSuffix = randomSuffix()
    const postId = await insertTestPost({
      title: `Post Delete Owner ${deleteSuffix}`,
      slug: `pw-post-del-owner-${deleteSuffix}`,
      createdById: TEST_USER_ID,
      markdown: 'Post delete owner test.',
      postType: 'discussion',
    })

    await loginAsTestUser(page)
    await navigateTo(page, `/discussion/${postId}`)

    // Open the overflow kebab to reveal the delete trigger
    await page.getByTestId('post-detail-overflow-trigger').click()

    const deleteButton = page.getByTestId('post-delete-trigger')
    await expect(deleteButton).toBeVisible()

    await deleteButton.click()

    // Dialog should open
    await expect(page.getByRole('alertdialog')).toBeVisible()

    await page.keyboard.press('Escape')
    const trigger = page.getByTestId('post-detail-overflow-trigger')
    await expect(trigger).toBeFocused()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await trigger.click()
    await deleteButton.click()

    // Confirm deletion
    await page.getByTestId('post-delete-confirm').click()

    // Should redirect away from the post
    await expect(page).not.toHaveURL(`/discussion/${postId}`)
  })
})
