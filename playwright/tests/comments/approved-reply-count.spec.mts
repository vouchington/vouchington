import { randomSuffix } from '@vouchington/playwright'
import { insertTestPost } from '../../../backend/test-helpers/index.mts'
import { loginAsAdmin } from '../../helpers/auth.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test('posting and deleting an approved administrator reply preserves the original total', async ({
  page,
}) => {
  const suffix = randomSuffix()
  const createdById = '019f0000-0000-7000-8000-000000000000'
  const rootId = await insertTestPost({
    title: 'Administrator replies',
    slug: `pw-admin-replies-${suffix}`,
    markdown: 'One published reply',
    createdById,
    postType: 'discussion',
  })
  await insertTestPost({
    title: '',
    slug: `pw-original-reply-${suffix}`,
    markdown: 'Original reply',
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
  const text = `Administrator reply ${suffix}`
  const input = page.getByTestId('root-comment-textarea')
  await input.click()
  await input.pressSequentially(text)
  await input.press('Control+Enter')
  const reply = page.getByTestId('comment-node').filter({ hasText: text })
  await expect(reply).toBeVisible()
  await expect(reply.getByTestId('comment-pending-review')).toHaveCount(0)
  await expect(tab).toHaveText('Comments (2)')
  await reply.getByTestId('delete-comment-button').click()
  await page.getByTestId('comment-delete-confirm-button').click()
  await expect(reply).toHaveCount(0)
  await expect(tab).toHaveText('Comments (1)')
  await expect(page.getByTestId('comment-node').filter({ hasText: 'Original reply' })).toBeVisible()
})
