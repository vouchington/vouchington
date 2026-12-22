import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import { createTestPost } from '../../../backend/test-helpers/entities/create-test-entities.mts'

test.use({ storageState: AUTH_STATE })

test('clicking Show earlier replies loads omitted ancestors and hides the button', async ({
  page,
}) => {
  const author = requireTestValue(await createTestUser(), 'Failed to create ancestor author')
  const root = await createTestPost({
    user: author,
    post_type: 'discussion',
    title: `Ancestor trail ${randomSuffix()}`,
  })
  let parentId = root.id
  for (let depth = 0; depth < 7; depth++) {
    const comment = await createTestPost({
      user: author,
      post_type: 'comment',
      parent_post_id: parentId,
      markdown: `Ancestor level ${depth}`,
    })
    parentId = comment.id
  }

  await navigateTo(page, `/discussion/${root.id}/comment/${parentId}`)

  await expect(page.getByText('Ancestor level 1')).toBeVisible()
  await expect(page.getByText('Ancestor level 5')).toBeVisible()
  await expect(page.getByText('Ancestor level 0')).toHaveCount(0)

  const showEarlierButton = page.getByTestId('comment-ancestor-trail-retry')
  await expect(showEarlierButton).toBeVisible()
  await expect(showEarlierButton).toHaveText('Show earlier replies')

  const ancestorsPromise = page.waitForResponse(
    r => r.url().includes(`/api/v1/posts/${parentId}/ancestors`) && r.status() === 200,
  )
  await showEarlierButton.click()
  await ancestorsPromise

  await expect(page.getByText('Ancestor level 0')).toBeVisible()
  await expect(showEarlierButton).toHaveCount(0)
})

test('replying in a deep thread and opening the reply permalink renders its ancestor trail', async ({
  page,
}) => {
  const suffix = randomSuffix()
  const author = requireTestValue(await createTestUser(), 'Failed to create ancestor author')
  const root = await createTestPost({
    user: author,
    post_type: 'discussion',
    title: `Deep thread ${suffix}`,
  })
  const commentIds: string[] = []
  let parentId = root.id
  for (let depth = 0; depth < 6; depth++) {
    const comment = await createTestPost({
      user: author,
      post_type: 'comment',
      parent_post_id: parentId,
      markdown: `Thread level ${depth}`,
    })
    commentIds.push(comment.id)
    parentId = comment.id
  }
  const depth4Id = requireTestValue(commentIds[4], 'Failed to seed depth-4 comment')

  await navigateTo(page, `/discussion/${root.id}/comment/${depth4Id}`)

  await waitForCommentTree(page.getByTestId('comment-tree'))
  await page.getByTestId('comment-reply-button').first().click()
  const replyText = `Deep reply ${suffix}`
  const replyForm = page.locator('form').filter({ has: page.getByTestId('comment-reply-textarea') })
  const textarea = replyForm.getByTestId('comment-reply-textarea')
  await textarea.fill(replyText)

  const replyPromise = page.waitForResponse(
    r => r.request().method() === 'POST' && r.url().includes('/api/v1/posts') && r.status() < 400,
  )
  await replyForm.getByTestId('comment-reply-submit').click()
  await replyPromise

  const replyNode = page
    .getByTestId('comment-node')
    .filter({ has: page.getByTestId('comment-node-content').filter({ hasText: replyText }) })
    .last()
  await expect(replyNode).toBeVisible()
  await replyNode.getByTestId('comment-permalink-link').first().click()

  await expect(page).toHaveURL(/\/discussion\/[^/]+\/comment\/[^/]+$/)
  await waitForBelowFoldHydration(page)
  await expect(page.locator('main')).toContainText(replyText)
  await expect(page.getByText('Thread level 5')).toBeVisible()

  const showEarlierButton = page.getByTestId('comment-ancestor-trail-retry')
  await expect(showEarlierButton).toBeVisible()

  const ancestorsPromise = page.waitForResponse(
    r => r.url().includes('/api/v1/posts/') && r.url().includes('/ancestors') && r.status() === 200,
  )
  await showEarlierButton.click()
  await ancestorsPromise

  await expect(page.getByText('Thread level 0')).toBeVisible()
})
