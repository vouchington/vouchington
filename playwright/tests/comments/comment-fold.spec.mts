import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import { blockUser, createTestUser, insertTestPost } from '../../../backend/test-helpers/index.mts'

test('a reader can show a blocked comment with the keyboard', async ({ page }) => {
  const [reader, author] = await Promise.all([createTestUser(), createTestUser()])
  await blockUser(reader, author)
  const suffix = randomSuffix()
  const rootId = await insertTestPost({
    title: 'Comment thread',
    slug: `pw-fold-${suffix}`,
    createdById: reader.id,
    markdown: 'Discussion',
    postType: 'discussion',
  })
  const markdown = `Folded reply ${suffix}`
  await insertTestPost({
    title: '',
    slug: `pw-fold-reply-${suffix}`,
    createdById: author.id,
    markdown,
    postType: 'comment',
    rootId,
    parentId: rootId,
  })
  await loginAsUser(page, reader.id)
  await navigateTo(page, `/discussion/${rootId}`)
  await expect(page.getByText('Comment from someone you blocked')).toBeVisible()
  await expect(page.getByText(markdown)).toHaveCount(0)
  await page.getByRole('button', { name: 'Show comment' }).press('Enter')
  await expect(page.getByTestId('comment-body').filter({ hasText: markdown })).toBeFocused()
  await expect(page.getByText(markdown)).toBeVisible()
})
