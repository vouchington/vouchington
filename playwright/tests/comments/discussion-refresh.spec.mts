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
