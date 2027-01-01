import { randomSuffix } from '@vouchington/playwright'
import { insertTestPost } from '../../../backend/test-helpers/index.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'

async function openDiscussion(page: Page, administrator = false) {
  const user = await withCleanUser(page, { administrator })
  const suffix = randomSuffix()
  const rootId = await insertTestPost({
    title: 'Travel tips',
    slug: `travel-${suffix}`,
    postType: 'discussion',
    createdById: user.id,
    markdown: 'Where should we meet?',
  })
  const id = await insertTestPost({
    title: '',
    slug: `station-${suffix}`,
    postType: 'comment',
    createdById: user.id,
    markdown: 'By the station.',
    rootId,
    parentId: rootId,
  })
  await navigateTo(page, `/discussion/${rootId}`)
  const tree = page.getByTestId('comment-tree')
  await waitForCommentTree(tree)
  const node = tree.getByTestId('comment-node').first()
  return { node, id, toggle: node.getByTestId('comment-collapse-button') }
}

test('a folded reply guards navigation until discarded', async ({ page }) => {
  const { node, toggle, id } = await openDiscussion(page)
  await node.getByTestId('comment-reply-button').click()
  const draft = node.getByTestId('comment-reply-textarea')
  await draft.fill('Beside the ticket office')
  await toggle.click()
  await expect(draft).toBeHidden()
  const link = node.getByTestId('comment-permalink-link')
  await link.click()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await toggle.click()
  await expect(draft).toHaveValue('Beside the ticket office')
  await node.getByTestId('comment-reply-cancel').click()
  await link.click()
  await expect(page).toHaveURL(new RegExp(`/comment/${id}$`))
})

async function failWhileFolded(page: Page, action: 'reply' | 'edit') {
  // A fresh account is below the seven-day contribution age for new replies.
  const { node, toggle, id } = await openDiscussion(page, action === 'reply')
  await node.getByTestId(`comment-${action}-button`).click()
  const field = node.getByTestId(`comment-${action}-textarea`)
  const text = 'Meet at the ticket office at noon.'
  await field.fill(text)
  const anonymous = node.getByRole('checkbox', { name: 'Reply anonymously' })
  if (action === 'reply') await anonymous.check()
  const path = action === 'reply' ? '**/api/v1/posts' : `**/api/v1/posts/${id}`
  const release = Promise.withResolvers<void>()
  await page.route(
    path,
    async route => {
      await release.promise
      await route.fulfill({ status: 500, json: { message: 'Save failed.' } })
    },
    { times: 1 },
  )
  const save = node.getByTestId(
    action === 'reply' ? 'comment-reply-submit' : 'comment-edit-save-button',
  )
  const started = page.waitForRequest(path)
  try {
    await save.click()
    await started
    await toggle.click()
    await expect(field).toBeHidden()
  } finally {
    release.resolve()
  }
  await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeVisible()
  await toggle.click()
  await expect(field).toHaveValue(text)
  return {
    anonymous,
    field,
    retry: async () => {
      const response = page.waitForResponse(path)
      await save.click()
      expect((await response).ok()).toBe(true)
      await expect(field).toBeHidden()
      await node.getByTestId('comment-permalink-link').first().click()
      await expect(page).toHaveURL(new RegExp(`/comment/${id}$`))
    },
  }
}

test.describe('failed writes', () => {
  test.use({
    expectedServerErrors: [
      {
        pattern: /api\/v1\/posts(?:\/[a-f0-9-]+)?$/,
        reason: 'The first reply or edit is held and failed.',
      },
    ],
    allowErrorToasts: 'Fail one comment write while the form is folded.',
  })

  test('a folded edit can retry its failed write', async ({ page }) => {
    const { field, retry } = await failWhileFolded(page, 'edit')
    await expect(field).toBeEditable()
    await retry()
  })

  test('an unchanged edit can leave after a failed save without a discard prompt', async ({
    page,
  }) => {
    const { node, id } = await openDiscussion(page)
    await node.getByTestId('comment-edit-button').click()
    await expect(node.getByTestId('comment-edit-textarea')).toHaveValue('By the station.')
    await page.route(
      `**/api/v1/posts/${id}`,
      route => route.fulfill({ status: 500, json: { message: 'Save failed.' } }),
      { times: 1 },
    )
    await node.getByTestId('comment-edit-save-button').click()
    await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeVisible()
    await node.getByTestId('comment-permalink-link').click()
    await expect(page).toHaveURL(new RegExp(`/comment/${id}$`))
  })

  test('a folded reply can retry its failed write anonymously', async ({ page }) => {
    const { anonymous, retry } = await failWhileFolded(page, 'reply')
    await expect(anonymous).toBeChecked()
    await retry()
  })
})
