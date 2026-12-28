import { randomSuffix } from '@vouchington/playwright'
import { insertTestPost } from '../../../backend/test-helpers/index.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.use({ storageState: ADMIN_AUTH_STATE })

test('a corrected reply follows the deleted original after a refresh', async ({ page }) => {
  const suffix = randomSuffix()
  const createdById = '019f0000-0000-7000-8000-000000000000'
  const rootId = await insertTestPost({
    title: 'Opening hours',
    slug: `pw-correction-${suffix}`,
    markdown: 'When does the museum open?',
    createdById,
    postType: 'discussion',
  })
  const parentId = await insertTestPost({
    title: '',
    slug: `pw-hours-${suffix}`,
    markdown: 'Saturday hours',
    createdById,
    postType: 'comment',
    parentId: rootId,
    rootId,
  })
  await insertTestPost({
    title: '',
    slug: `pw-old-hours-${suffix}`,
    markdown: 'Opens at nine',
    createdById,
    postType: 'comment',
    parentId,
    rootId,
  })
  await navigateTo(page, `/discussion/${rootId}`)
  const tree = page.getByTestId('comment-tree')
  await waitForCommentTree(tree)
  const tab = page.getByTestId('post-detail-tab-comments')
  const parent = tree.getByTestId('comment-node').filter({ hasText: 'Saturday hours' })
  const replies = parent.getByTestId('comment-node')
  const bodies = replies
    .getByTestId('comment-node-content')
    .or(replies.getByTestId('comment-deleted-placeholder'))
  await expect(tab).toHaveText('Comments (2)')
  await replies.getByTestId('delete-comment-button').click()
  await page.getByTestId('comment-delete-confirm-button').click()
  await expect(tab).toHaveText('Comments (1)')
  await parent.getByTestId('comment-reply-button').click()
  const input = parent.getByTestId('comment-reply-textarea')
  await input.pressSequentially('Opens at ten')
  await input.press('Control+Enter')
  await expect(bodies.filter({ hasText: 'Opens at ten' })).toBeVisible()
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByTestId('post-detail-lock-button').click()
  await expect(page.getByTestId('root-comment-textarea')).toHaveCount(0)
  await expect(bodies).toHaveText(['[deleted]', 'Opens at ten'])
  await expect(tab).toHaveText('Comments (2)')
  await reloadPage(page)
  await waitForCommentTree(tree)
  await expect(bodies).toHaveText(['Opens at ten'])
  await expect(tab).toHaveText('Comments (2)')
})
