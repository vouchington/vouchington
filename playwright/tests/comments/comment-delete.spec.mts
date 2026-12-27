import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUser,
  createTestUserWithAge,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

let rootPostId: string
let commentAuthorId: string
let otherUserId: string
let suffix = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  suffix = randomSuffix()
  const commentAuthor = await createTestUser({ username: `pw-comment-del-author-${suffix}` })
  if (!commentAuthor) throw new Error('Failed to create comment author')
  commentAuthorId = commentAuthor.id

  const otherUser = await createTestUser({ username: `pw-comment-del-other-${suffix}` })
  if (!otherUser) throw new Error('Failed to create other user')
  otherUserId = otherUser.id

  rootPostId = await insertTestPost({
    title: `Comment Delete Root Post ${suffix}`,
    slug: `pw-comment-delete-root-${suffix}`,
    createdById: TEST_USER_ID,
    markdown: 'Root post for comment delete tests.',
    postType: 'discussion',
  })
})

test.describe('Comment Delete', () => {
  test('signed-out user sees no Delete button on comment', async ({ page }) => {
    const anonCommentText = `Comment for anon delete test ${suffix}`
    await insertTestPost({
      title: '',
      slug: `pw-comment-del-anon-${suffix}`,
      createdById: commentAuthorId,
      markdown: anonCommentText,
      postType: 'comment',
      rootId: rootPostId,
      parentId: rootPostId,
    })

    await navigateTo(page, `/discussion/${rootPostId}`)

    const comment = page.getByTestId('comment-node').filter({ hasText: anonCommentText })
    await expect(comment.getByTestId('comment-node-content')).toBeVisible()
    await expect(page.getByTestId('delete-comment-button')).toHaveCount(0)
  })

  test('non-author sees no Delete button on comment', async ({ page }) => {
    const nonAuthorCommentText = `Comment for non-author delete test ${suffix}`
    await insertTestPost({
      title: '',
      slug: `pw-comment-del-nonauth-${suffix}`,
      createdById: commentAuthorId,
      markdown: nonAuthorCommentText,
      postType: 'comment',
      rootId: rootPostId,
      parentId: rootPostId,
    })

    await loginAsUser(page, otherUserId)
    await navigateTo(page, `/discussion/${rootPostId}`)

    const comment = page.getByTestId('comment-node').filter({ hasText: nonAuthorCommentText })
    await expect(comment.getByTestId('comment-node-content')).toBeVisible()
    await expect(page.getByTestId('delete-comment-button')).toHaveCount(0)
  })

  test('comment author can delete comment; [deleted] placeholder shown', async ({ page }) => {
    const deleteSuffix = randomSuffix()
    const postId = await insertTestPost({
      title: `Published comment deletion ${deleteSuffix}`,
      slug: `pw-comment-delete-published-${deleteSuffix}`,
      createdById: TEST_USER_ID,
      markdown: 'Root post with one published comment.',
      postType: 'discussion',
    })
    const commentMarkdown = `Comment to delete ${deleteSuffix}`
    await insertTestPost({
      title: '',
      slug: `pw-comment-del-author-${deleteSuffix}`,
      createdById: commentAuthorId,
      markdown: commentMarkdown,
      postType: 'comment',
      rootId: postId,
      parentId: postId,
    })

    await loginAsUser(page, commentAuthorId)
    await navigateTo(page, `/discussion/${postId}`)

    const commentsTab = page.getByTestId('post-detail-tab-comments')
    await expect(commentsTab).toHaveText('Comments (1)')
    const targetComment = page.getByTestId('comment-node').filter({ hasText: commentMarkdown })
    await expect(targetComment.getByTestId('comment-node-content')).toBeVisible()

    // Scope to the specific comment-node containing our text, not the first delete button globally
    const deleteButton = targetComment.getByTestId('delete-comment-button')
    await expect(deleteButton).toBeVisible()

    // Scroll into view so React bumps hydration priority for this below-fold component
    await deleteButton.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)

    await deleteButton.click()

    // Confirm dialog should appear
    await expect(page.getByRole('alertdialog')).toBeVisible()

    // Confirm deletion
    await page.getByTestId('comment-delete-confirm-button').click()

    await expect(commentsTab).toHaveText('Comments (0)')
    await expect(page.getByTestId('comment-deleted-placeholder')).toBeVisible()
    await expect(page.getByTestId('comment-node').filter({ hasText: commentMarkdown })).toHaveCount(
      0,
    )
  })

  test('author can lock and delete a comment they just posted, without a reload', async ({
    page,
  }) => {
    const newSuffix = randomSuffix()
    const author = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, {
        username: `pw-comment-new-author-${newSuffix}`,
      }),
      'Failed to create new comment author',
    )
    const newCommentText = `Posted by mistake ${newSuffix}`
    const postId = await insertTestPost({
      title: `Comment Delete New Comment ${newSuffix}`,
      slug: `pw-comment-delete-new-${newSuffix}`,
      createdById: TEST_USER_ID,
      markdown: 'Root post for deleting a new comment.',
      postType: 'discussion',
    })

    await insertTestPost({
      title: '',
      slug: `pw-comment-existing-${newSuffix}`,
      createdById: commentAuthorId,
      markdown: 'An existing published comment',
      postType: 'comment',
      rootId: postId,
      parentId: postId,
    })
    await loginAsUser(page, author.id)
    await navigateTo(page, `/discussion/${postId}`)
    await waitForCommentTree(page.getByTestId('comment-tree'))
    const textarea = page.getByTestId('root-comment-textarea')
    await textarea.click()
    await textarea.pressSequentially(newCommentText)
    // The keyboard shortcut submits the form.
    await textarea.press('Control+Enter')

    const newComment = page.getByTestId('comment-node').filter({ hasText: newCommentText })
    await expect(newComment.getByTestId('comment-pending-review')).toBeVisible()
    await expect(newComment.getByTestId('comment-edit-button')).toBeVisible()
    await expect(newComment.getByTestId('comment-reply-button')).toBeVisible()
    await newComment.getByTestId('post-lock-button-toggle').click()
    await expect(newComment.getByTestId('comment-reply-button')).toHaveCount(0)
    const commentsTab = page.getByTestId('post-detail-tab-comments')
    await expect(commentsTab).toHaveText('Comments (1)')
    await newComment.getByTestId('delete-comment-button').click()
    await page.getByTestId('comment-delete-confirm-button').click()

    await expect(newComment).toHaveCount(0)
    await expect(commentsTab).toHaveText('Comments (1)')
    await expect(page.getByTestId('comment-deleted-placeholder')).toBeVisible()
  })
})
