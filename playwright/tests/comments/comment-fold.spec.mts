import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  blockUser,
  muteUser,
  createTestUser,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'

for (const [reason, applyRelation] of [
  ['blocked', blockUser],
  ['muted', muteUser],
] as const) {
  test.describe(reason, () => {
    test('a reader can show the comment in a thread and on its permalink with the keyboard', async ({
      page,
    }) => {
      const [reader, author] = await Promise.all([createTestUser(), createTestUser()])
      const suffix = randomSuffix()
      const rootId = await insertTestPost({
        title: 'Comment thread',
        slug: `pw-fold-${suffix}`,
        createdById: reader.id,
        markdown: 'Discussion',
        postType: 'discussion',
      })
      const markdown = `The cafe opens at nine (${reason}).`
      const id = await insertTestPost({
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
      await expect(page.getByText(markdown)).toBeVisible()
      await page.getByTestId('comment-permalink-link').click()
      await expect(page).toHaveURL(new RegExp(`/comment/${id}$`))
      await expect(page.getByText(markdown)).toBeVisible()
      await applyRelation(reader, author)
      await page.getByTestId('comment-permalink-root-link').click()
      await expect(page.getByText(`Comment from someone you ${reason}`)).toBeVisible()
      await expect(page.getByText(markdown)).toHaveCount(0)
      await page.getByRole('button', { name: 'Show comment' }).press('Enter')
      await expect(page.getByTestId('comment-body').filter({ hasText: markdown })).toBeFocused()
      await expect(page.getByText(markdown)).toBeVisible()
      await page.getByTestId('comment-permalink-link').click()
      await expect(page).toHaveURL(new RegExp(`/comment/${id}$`))
      await expect(page.getByText(`Comment from someone you ${reason}`)).toBeVisible()
      await expect(page.getByText(markdown)).toHaveCount(0)
      expect(await page.title()).not.toContain(markdown)
      for (const selector of [
        'meta[name="description"]',
        'meta[property="og:description"]',
        'meta[name="twitter:description"]',
      ]) {
        await expect(page.locator(selector)).toHaveAttribute('content', /Comment on Comment thread/)
      }
      await page.getByRole('button', { name: 'Show comment' }).press('Enter')
      await expect(page.getByText(markdown)).toBeVisible()
    })
  })
}
