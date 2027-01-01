import { withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import { insertTestPost } from '../../../backend/test-helpers/index.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.use({ storageState: ADMIN_AUTH_STATE })

test('posting an earlier reply leaves a newer draft open', async ({ page }) => {
  const suffix = randomSuffix()
  const createdById = '019f0000-0000-7000-8000-000000000000'
  const rootId = await insertTestPost({
    title: 'Weekend plans',
    slug: `pw-trip-${suffix}`,
    markdown: 'Where should we go?',
    createdById,
    postType: 'discussion',
  })
  for (const place of ['Park', 'Museum']) {
    await insertTestPost({
      title: '',
      slug: `pw-place-${place.toLowerCase()}-${suffix}`,
      markdown: place,
      createdById,
      postType: 'comment',
      parentId: rootId,
      rootId,
    })
  }
  await navigateTo(page, `/discussion/${rootId}`)
  const tree = page.getByTestId('comment-tree')
  await waitForCommentTree(tree)
  const park = tree.getByTestId('comment-node').filter({ hasText: 'Park' })
  const museum = tree.getByTestId('comment-node').filter({ hasText: 'Museum' })
  const hold = Promise.withResolvers<void>()
  let requestStarted = false
  await page.route('**/api/v1/posts', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    requestStarted = true
    await hold.promise
    await route.continue()
  })
  await park.getByTestId('comment-node-actions-quote').press('Enter')
  const quotedDraft = park.getByTestId('comment-reply-textarea')
  await expect(quotedDraft).toBeFocused()
  await expect(quotedDraft).toHaveValue(/Park/)
  const toggle = park.getByTestId('comment-node-header-toggle-thread')
  await toggle.press('Enter')
  await expect(quotedDraft).toBeHidden()
  await page.keyboard.press('Enter')
  await expect(quotedDraft).toBeVisible()
  await expect(toggle).toBeFocused()
  await quotedDraft.fill('Bring a picnic')
  await park.getByRole('checkbox', { name: 'Reply anonymously' }).check()
  await park.getByTestId('comment-node-actions-quote').press('Enter')
  await expect(quotedDraft).toBeFocused()
  await expect(quotedDraft).toHaveValue(/Park[\s\S]*Bring a picnic/)
  await expect(park.getByRole('checkbox', { name: 'Reply anonymously' })).toBeChecked()
  await quotedDraft.fill('Bring a picnic')
  await park.getByTestId('comment-reply-submit').click()
  const draft = museum.getByTestId('comment-reply-textarea')
  try {
    const replyRequestTimeoutMs = 5000
    await expect
      .poll(() => requestStarted, {
        message: 'Expected to intercept the reply POST to /api/v1/posts',
        timeout: replyRequestTimeoutMs,
      })
      .toBe(true)
    await expect(park.getByTestId('comment-reply-cancel')).toBeDisabled()
    await expect(park.getByRole('checkbox', { name: 'Reply anonymously' })).toBeDisabled()
    await museum.getByTestId('comment-reply-button').click()
    await draft.pressSequentially('Tickets are free')
    await expect(draft).toHaveValue('Tickets are free')
  } finally {
    hold.resolve()
  }
  await expect(park).toContainText('Bring a picnic')
  await expect(draft).toHaveValue('Tickets are free')
})

test('folding a thread and changing reply targets keep drafts separate', async ({ page }) => {
  const user = await withCleanUser(page)
  const suffix = randomSuffix()
  const rootId = await insertTestPost({
    title: 'Walking tour',
    slug: `walk-${suffix}`,
    postType: 'discussion',
    createdById: user.id,
    markdown: 'Join a guided walk.',
  })
  for (const place of ['Gallery', 'Plaza']) {
    await insertTestPost({
      title: '',
      slug: `walk-${place.toLowerCase()}-${suffix}`,
      postType: 'comment',
      createdById: user.id,
      markdown: place,
      parentId: rootId,
      rootId,
    })
  }
  await navigateTo(page, `/discussion/${rootId}`)
  const tree = page.getByTestId('comment-tree')
  await waitForCommentTree(tree)
  const first = tree.getByTestId('comment-node').first()
  const second = tree.getByTestId('comment-node').nth(1)
  await first.getByTestId('comment-reply-button').click()
  const draft = first.getByTestId('comment-reply-textarea')
  const box = first.getByRole('checkbox', { name: 'Reply anonymously' })
  await draft.pressSequentially('I can come on Friday')
  await box.check()
  const toggle = first.getByTestId('comment-collapse-button')
  await toggle.click()
  await expect(draft).toBeHidden()
  await toggle.click()
  await expect(draft).toHaveValue('I can come on Friday')
  await expect(box).toBeChecked()
  await second.getByTestId('comment-reply-button').click()
  await expect(second.getByTestId('comment-reply-textarea')).toHaveValue('')
  await expect(second.getByRole('checkbox', { name: 'Reply anonymously' })).not.toBeChecked()
  await first.getByTestId('comment-reply-button').click()
  await expect(draft).toHaveValue('I can come on Friday')
  await expect(box).toBeChecked()
  await first.getByTestId('comment-reply-cancel').click()
  await first.getByTestId('comment-reply-button').click()
  await expect(draft).toHaveValue('')
  await expect(box).not.toBeChecked()
  await first.getByTestId('comment-reply-cancel').click()
  await first.getByTestId('comment-edit-button').click()
  const edit = first.getByTestId('comment-edit-textarea')
  await edit.fill('Please keep this edit')
  await toggle.click()
  await expect(edit).toBeHidden()
  await toggle.click()
  await expect(edit).toHaveValue('Please keep this edit')
})
