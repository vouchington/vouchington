import { insertTestPost } from '../../../backend/test-helpers/index.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'

async function editTitle(tab: Page) {
  await tab.getByTestId('post-form-title-input').fill('Second title')
  await tab.getByTestId('post-form-submit').click()
  await expect(tab.getByTestId('post-detail-heading')).toContainText('Second title')
}
async function editBody(tab: Page) {
  await tab.getByTestId('post-form-content-textarea').fill('Second body')
  await tab.getByTestId('post-form-submit').click()
  await expect(tab.getByTestId('post-detail-content')).toContainText('Second body')
}
async function concurrentEdits(page: Page, first: typeof editTitle, second: typeof editTitle) {
  const owner = await withCleanUser(page)
  const slug = `concurrent-${randomSuffix()}`
  await insertTestPost({
    slug,
    title: 'First title',
    markdown: 'First body',
    postType: 'discussion',
    createdById: owner.id,
  })
  const older = await page.context().newPage()
  for (const tab of [older, page]) {
    await navigateTo(tab, `/discussion/${slug}/edit`)
    await expect(tab.getByTestId('post-form-title-input')).toHaveValue('First title')
    await expect(tab.getByTestId('post-form-content-textarea')).toHaveValue('First body')
  }
  await first(page)
  await second(older)
  await reloadPage(older)
  return older
}

test('an older title edit preserves a newer body', async ({ page }) => {
  const older = await concurrentEdits(page, editBody, editTitle)
  await expect(older.getByTestId('post-detail-heading')).toContainText('Second title')
  await expect(older.getByTestId('post-detail-content')).toContainText('Second body')
})

test('an older body edit preserves a newer title', async ({ page }) => {
  const older = await concurrentEdits(page, editTitle, editBody)
  await expect(older.getByTestId('post-detail-heading')).toContainText('Second title')
  await expect(older.getByTestId('post-detail-content')).toContainText('Second body')
})
