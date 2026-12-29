import { MOBILE_VIEWPORTS, randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestList,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test('a reader can add and remove a discussion from an existing list', async ({
  page,
  withMonitoredPage,
}) => {
  const author = await createTestUser()
  const slug = `train-${randomSuffix()}`
  const title = 'Night trains in Spain'
  await insertTestPost({
    slug,
    title,
    postType: 'discussion',
    createdById: author.id,
    markdown: 'Guide to sleeper trains.',
  })
  const member = await withCleanUser(page)
  const list = await insertTestList({ ownerUserId: member.id, name: 'Travel' })
  await navigateTo(page, `/list/${list.id}`)
  await expect(page.getByTestId('list-empty')).toBeVisible()
  await withMonitoredPage(async reader => {
    await loginAsUser(reader, member.id)
    const open = async () => {
      await reader.getByTestId('post-detail-overflow-trigger').click()
      await reader.getByTestId('add-to-list-menu-item').click()
    }
    const checkbox = reader
      .getByTestId('add-to-list-checklist')
      .getByRole('checkbox', { name: list.name })
    await navigateTo(reader, `/discussion/${slug}`)
    await open()
    await checkbox.click()
    await expect(checkbox).toBeChecked()
    await reloadPage(page)
    await expect(page.getByTestId('list-item')).toContainText(title)
    await reloadPage(reader)
    await open()
    await expect(checkbox).toBeChecked()
    await checkbox.click()
    await expect(checkbox).not.toBeChecked()
    await reloadPage(page)
    await expect(page.getByTestId('list-empty')).toBeVisible()
  })
})

test('a mobile author can create a list from a discussion', async ({ page }) => {
  const user = await withCleanUser(page)
  const slug = `train-${randomSuffix()}`
  await insertTestPost({
    slug,
    title: 'Day trips',
    postType: 'discussion',
    createdById: user.id,
    markdown: 'Guide to day trips.',
  })
  await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
  await navigateTo(page, `/discussion/${slug}`)
  const open = async () => {
    await page.getByTestId('post-detail-overflow-trigger').click()
    await page.getByTestId('add-to-list-menu-item').click()
  }
  await open()
  const name = page.getByTestId('quick-create-list-name')
  await name.fill('Weekend plans')
  await name.press('Enter')
  const checkbox = page
    .getByTestId('add-to-list-checklist')
    .getByRole('checkbox', { name: 'Weekend plans' })
  await expect(checkbox).toBeChecked()
  await reloadPage(page)
  await open()
  await expect(checkbox).toBeChecked()
})
