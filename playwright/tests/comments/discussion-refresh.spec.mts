import { randomSuffix } from '@vouchington/playwright'
import { insertTestPost } from '../../../backend/test-helpers/index.mts'
import { loginAsAdmin } from '../../helpers/auth.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test('a deleted reply stays out of the total after a lock refresh and a new visit', async ({
  page,
}) => {
  const suffix = randomSuffix()
  const createdById = '019f0000-0000-7000-8000-000000000000'
  const rootId = await insertTestPost({
    title: 'Discussion refresh',
    slug: `pw-refresh-${suffix}`,
    markdown: 'Lock after deleting the reply.',
    createdById,
    postType: 'discussion',
  })
  await insertTestPost({
    title: '',
    slug: `pw-refresh-reply-${suffix}`,
    markdown: 'Published reply',
    createdById,
    postType: 'comment',
    parentId: rootId,
    rootId,
  })
  await loginAsAdmin(page)
  await navigateTo(page, `/discussion/${rootId}`)
  await waitForCommentTree(page.getByTestId('comment-tree'))
  const tab = page.getByTestId('post-detail-tab-comments')
  await expect(tab).toHaveText('Comments (1)')
  await expect(page.getByTestId('root-comment-textarea')).toBeVisible()
  await page.getByTestId('delete-comment-button').click()
  await page.getByTestId('comment-delete-confirm-button').click()
  await expect(tab).toHaveText('Comments (0)')
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByTestId('post-detail-lock-button').click()
  await expect(page.getByTestId('root-comment-textarea')).toHaveCount(0)
  await expect(tab).toHaveText('Comments (0)')
  const placeholder = page.getByTestId('comment-deleted-placeholder')
  await expect(placeholder).toBeVisible()
  await expect(page.getByTestId('comment-tree')).not.toContainText('Published reply')
  await reloadPage(page)
  await waitForCommentTree(page.getByTestId('comment-tree'))
  await expect(placeholder).toHaveCount(0)
  await expect(tab).toHaveText('Comments (0)')
})

test('a deleted middle reply stays between its siblings under the same parent after refresh', async ({
  page,
}) => {
  const suffix = randomSuffix()
  const createdById = '019f0000-0000-7000-8000-000000000000'
  const now = Date.now()
  const rootId = await insertTestPost({
    title: 'Train travel',
    createdAt: new Date(now - 5000),
    slug: `pw-nested-refresh-${suffix}`,
    markdown: 'What should I bring for an overnight trip?',
    createdById,
    postType: 'discussion',
  })
  const addComment = (parentId: string, slug: string, markdown: string, secondsAgo: number) =>
    insertTestPost({
      title: '',
      slug: `pw-nested-${slug}-${suffix}`,
      createdAt: new Date(now - secondsAgo * 1000),
      markdown,
      createdById,
      postType: 'comment',
      parentId,
      rootId,
    })
  const parentId = await addComment(rootId, 'parent', 'My packing list', 4)
  await addComment(parentId, 'oldest', 'A travel pillow', 3)
  await addComment(parentId, 'middle', 'A spare charger', 2)
  await addComment(parentId, 'newest', 'A water bottle', 1)

  await loginAsAdmin(page)
  await navigateTo(page, `/discussion/${rootId}`)
  const tree = page.getByTestId('comment-tree')
  await waitForCommentTree(tree)
  const tab = page.getByTestId('post-detail-tab-comments')
  const parent = tree.getByTestId('comment-node').filter({ hasText: 'My packing list' })
  const replies = parent.getByTestId('comment-node')
  const bodies = replies
    .getByTestId('comment-node-content')
    .or(replies.getByTestId('comment-deleted-placeholder'))
  await expect(page.getByTestId('root-comment-textarea')).toBeVisible()
  await expect(tab).toHaveText('Comments (4)')
  await expect(bodies).toHaveText(['A travel pillow', 'A spare charger', 'A water bottle'])
  await replies.filter({ hasText: 'A spare charger' }).getByTestId('delete-comment-button').click()
  await page.getByTestId('comment-delete-confirm-button').click()
  const withMarker = ['A travel pillow', '[deleted]', 'A water bottle']
  await expect(bodies).toHaveText(withMarker)
  await expect(tab).toHaveText('Comments (3)')

  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByTestId('post-detail-lock-button').click()
  await expect(page.getByTestId('root-comment-textarea')).toHaveCount(0)
  await expect(bodies).toHaveText(withMarker)
  await expect(tree.getByTestId('comment-deleted-placeholder')).toHaveCount(1)
  await expect(tree).not.toContainText('A spare charger')
  await expect(tab).toHaveText('Comments (3)')

  await reloadPage(page)
  await waitForCommentTree(tree)
  await expect(bodies).toHaveText(['A travel pillow', 'A water bottle'])
  await expect(tree.getByTestId('comment-deleted-placeholder')).toHaveCount(0)
  await expect(tab).toHaveText('Comments (3)')
})
