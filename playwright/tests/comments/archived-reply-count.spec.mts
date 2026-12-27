import { randomSuffix } from '@vouchington/playwright'
import { insertTestPost } from '../../../backend/test-helpers/index.mts'
import { archivePost } from '../../../backend/services/posts/archive.mts'
import { loginAsAdmin } from '../../helpers/auth.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test('deleting an archived reply preserves the count of its public sibling', async ({ page }) => {
  const suffix = randomSuffix()
  const createdById = '019f0000-0000-7000-8000-000000000000'
  const rootId = await insertTestPost({
    title: 'Planning the holiday train trip',
    slug: `pw-archived-reply-${suffix}`,
    markdown: 'Which departure works?',
    createdById,
    postType: 'discussion',
  })
  const reply = { title: '', createdById, postType: 'comment' as const, parentId: rootId, rootId }
  const archivedId = await insertTestPost({
    ...reply,
    slug: `pw-past-${suffix}`,
    markdown: 'The early train',
  })
  await archivePost(archivedId, createdById)
  await insertTestPost({
    ...reply,
    slug: `pw-current-${suffix}`,
    markdown: 'The afternoon train',
  })
  await loginAsAdmin(page)
  await navigateTo(page, `/discussion/${rootId}`)
  await waitForCommentTree(page.getByTestId('comment-tree'))
  const tab = page.getByTestId('post-detail-tab-comments')
  await expect(tab).toHaveText('Comments (1)')
  const archived = page.getByTestId('comment-node').filter({ hasText: 'The early train' })
  await archived.getByTestId('delete-comment-button').click()
  await page.getByTestId('comment-delete-confirm-button').click()
  await expect(page.getByTestId('comment-deleted-placeholder')).toBeVisible()
  await expect(page.getByText('The afternoon train', { exact: true })).toBeVisible()
  await expect(tab).toHaveText('Comments (1)')
})
