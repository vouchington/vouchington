import { navigateTo } from '../../helpers/hydration.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { insertTestPost, createTestUser } from '../../../backend/test-helpers/index.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

// Editing returns the comment to moderation, so each viewer needs a fresh published reply.
async function seedPublishedComment() {
  const suffix = randomSuffix()
  const originalCommentText = `Original comment text ${suffix}`
  const commentAuthor = await createTestUser({ username: `pw-comment-author-${suffix}` })
  if (!commentAuthor) throw new Error('Failed to create comment author')

  const rootPostId = await insertTestPost({
    title: `Comment Edit Root Post ${suffix}`,
    slug: `pw-comment-edit-root-${suffix}`,
    createdById: TEST_USER_ID,
    markdown: 'Root post for comment edit tests.',
    postType: 'discussion',
  })

  await insertTestPost({
    title: '',
    slug: `pw-comment-edit-comment-${suffix}`,
    createdById: commentAuthor.id,
    markdown: originalCommentText,
    postType: 'comment',
    rootId: rootPostId,
    parentId: rootPostId,
  })
  return { rootPostId, commentAuthorId: commentAuthor.id, originalCommentText, suffix }
}

test.describe('Comment Edit', () => {
  test('signed-out user sees no Edit button on comment', async ({ page }) => {
    const { rootPostId, originalCommentText } = await seedPublishedComment()
    await navigateTo(page, `/discussion/${rootPostId}`)

    const originalComment = page
      .getByTestId('comment-node')
      .filter({ hasText: originalCommentText })
    await expect(originalComment.getByTestId('comment-node-content')).toBeVisible()
    await expect(page.getByTestId('comment-edit-button')).toHaveCount(0)
  })

  test('comment author sees Edit button; clicking shows edit form; saving shows updated text', async ({
    page,
  }) => {
    const { rootPostId, commentAuthorId, originalCommentText, suffix } =
      await seedPublishedComment()
    await loginAsUser(page, commentAuthorId)
    await navigateTo(page, `/discussion/${rootPostId}`)

    const originalComment = page
      .getByTestId('comment-node')
      .filter({ hasText: originalCommentText })
    await expect(originalComment.getByTestId('comment-node-content')).toBeVisible()

    const editButton = page.getByTestId('comment-edit-button').first()
    await expect(editButton).toBeVisible()

    await waitForCommentTree(page.getByTestId('comment-tree'))
    await editButton.click()

    const editForm = page.getByTestId('comment-edit-form')
    await expect(editForm).toBeVisible()
    await expect(editForm.getByTestId('comment-node-edit-form-cancel')).toBeVisible()

    const updatedText = `Updated comment text ${suffix}`
    const textarea = editForm.getByTestId('comment-edit-textarea')
    await textarea.fill('')
    await textarea.pressSequentially(updatedText)

    await editForm.getByTestId('comment-edit-save-button').click()

    await expect(
      page.getByTestId('comment-node').filter({ hasText: updatedText }).first(),
    ).toBeVisible()
    await expect(page.getByTestId('comment-edit-form')).toHaveCount(0)

    // The author can still act on the comment without a reload.
    const updatedComment = page.getByTestId('comment-node').filter({ hasText: updatedText })
    await expect(updatedComment.getByTestId('comment-edit-button')).toBeVisible()
    await expect(updatedComment.getByTestId('delete-comment-button')).toBeVisible()
  })

  test('non-author sees no Edit button on comment', async ({ page }) => {
    const { rootPostId, originalCommentText, suffix } = await seedPublishedComment()
    const otherUser = requireTestValue(
      await createTestUser({ username: `pw-comment-edit-other-${suffix}` }),
      'Failed to create other user',
    )
    await loginAsUser(page, otherUser.id)
    await navigateTo(page, `/discussion/${rootPostId}`)

    await expect(
      page.getByTestId('comment-node-content').filter({ hasText: originalCommentText }),
    ).toBeVisible()
    await expect(page.getByTestId('comment-edit-button')).toHaveCount(0)
  })
})
