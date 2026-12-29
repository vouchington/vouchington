import { MOBILE_VIEWPORTS, randomSuffix } from '@vouchington/playwright'
import {
  createTestRssFeedItemWithUrl,
  insertTestList,
  insertTestRssFeed,
  insertTestTopic,
} from '../../../backend/test-helpers/index.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.describe('Managing a list', () => {
  test('a member creates, renames and deletes a list', async ({ page }) => {
    await withCleanUser(page)
    const name = `PW Created ${randomSuffix()}`

    await navigateTo(page, '/my/lists')
    await expect(page.getByTestId('my-lists-empty')).toBeVisible()
    await page.getByTestId('create-list-button').click()
    await expect(page.getByTestId('list-form-dialog')).toBeVisible()
    await page.getByTestId('list-form-name').fill(name)
    await page.getByTestId('list-form-submit').click()

    await expect(page.getByTestId('list-name')).toHaveText(name)
    await expect(page.getByTestId('list-empty')).toBeVisible()
    const sidebar = page.getByTestId('sidebar-group-lists')
    await expect(sidebar.getByRole('link', { name })).toBeVisible()

    await page.getByTestId('list-edit').click()
    await page.getByTestId('list-form-name').fill(`${name} again`)
    await page.getByTestId('list-form-description').fill('First line\nSecond line')
    await page.getByTestId('list-form-submit').click()
    await expect(page.getByTestId('list-name')).toHaveText(`${name} again`)
    // The visible text, where a browser shows a collapsed line break as a space.
    await expect
      .poll(() => page.getByTestId('list-description').innerText())
      .toBe('First line\nSecond line')
    await expect(sidebar.getByRole('link', { name: `${name} again` })).toBeVisible()

    await page.getByTestId('list-delete').click()
    await page.getByTestId('list-delete-confirm').click()
    await expect(page.getByTestId('my-lists-empty')).toBeVisible()
    await expect(sidebar.getByRole('link', { name })).toHaveCount(0)
  })

  test.describe('Keyboard save recovery', () => {
    test.use({ allowErrorToasts: 'Checks the conflict on the first save before retrying.' })

    test('a pending rename keeps the submitted fields locked until the list refreshes', async ({
      page,
    }) => {
      const user = await withCleanUser(page)
      const list = await insertTestList({ ownerUserId: user.id, name: 'Trips' })
      await navigateTo(page, `/list/${list.id}`)
      await page.getByTestId('list-edit').click()
      const name = page.getByTestId('list-form-name')
      const description = page.getByTestId('list-form-description')
      const visibility = page
        .getByTestId('list-form-dialog')
        .getByRole('radio', { name: 'Anyone with the link' })
      await name.fill('Train journeys')
      await description.fill('Summer')
      await visibility.click()

      const gate = Promise.withResolvers<void>()
      await page.route(
        `**/api/v1/lists/${list.id}`,
        async route => {
          await gate.promise
          await route.fulfill({ status: 409, json: { error: 'Conflict' } })
        },
        { times: 1 },
      )
      await name.press('Enter')
      try {
        await expect(description).toBeDisabled()
        await expect(name).toBeFocused()
        await expect(name).not.toBeEditable()
        await page.keyboard.type('x')
        await expect(name).toHaveValue('Train journeys')
        await expect(visibility).toBeDisabled()
      } finally {
        gate.resolve()
      }
      await expect(page.getByText('Conflict', { exact: true })).toBeVisible()
      await expect(name).toBeEditable()
      await expect(name).toBeFocused()
      await name.press('Enter')
      await expect(page.getByTestId('list-name')).toHaveText('Train journeys')
      await page.getByTestId('list-edit').click()
      await expect(name).toBeEditable()
      await expect(description).toHaveValue('Summer')
      await expect(visibility).toBeChecked()
    })
  })

  test('a stale rename keeps the shared link private until the owner republishes', async ({
    page,
    withMonitoredPage,
  }) => {
    const user = await withCleanUser(page)
    const list = await insertTestList({ ownerUserId: user.id, name: 'Trips', visibility: 'public' })
    const path = `/list/${list.id}`
    await navigateTo(page, path)
    await withMonitoredPage(async member => {
      await withCleanUser(member)
      // The same shared link must reflect each change for a different member.
      await navigateTo(member, path)
      const title = member.getByTestId('list-name')
      const unavailable = member.getByTestId('status-page-title')
      await withMonitoredPage(async other => {
        await loginAsUser(other, user.id)
        await navigateTo(other, path)
        await expect(title).toHaveText('Trips')
        await other.getByTestId('list-edit').click()
        await other.getByRole('radio', { name: 'Only you' }).click()
        await other.getByTestId('list-form-submit').click()
        await expect(other.getByTestId('list-form-dialog')).toHaveCount(0)
      })
      await reloadPage(member)
      await expect(unavailable).toContainText('Page not found')

      await page.getByTestId('list-edit').click()
      await page.getByTestId('list-form-name').fill('Train trips')
      await page.getByTestId('list-form-submit').click()
      await expect(page.getByTestId('list-name')).toHaveText('Train trips')
      await reloadPage(member)
      await expect(unavailable).toContainText('Page not found')

      await reloadPage(page)
      await page.getByTestId('list-edit').click()
      await expect(page.getByRole('radio', { name: 'Only you' })).toBeChecked()
      await page.getByRole('radio', { name: 'Anyone with the link' }).click()
      await page.getByTestId('list-form-submit').click()
      await expect(page.getByTestId('list-form-dialog')).toHaveCount(0)
      await reloadPage(member)
      await expect(title).toHaveText('Train trips')
    })
  })

  test('Back after creating a list shows it on My Lists', async ({ page }) => {
    await withCleanUser(page)
    const name = `PW Back ${randomSuffix()}`

    await navigateTo(page, '/my/lists')
    await expect(page.getByTestId('my-lists-empty')).toBeVisible()
    await page.getByTestId('create-list-button').click()
    await page.getByTestId('list-form-name').pressSequentially(name)
    await expect(page.getByTestId('list-form-submit')).toBeEnabled()
    await page.getByTestId('list-form-submit').click()
    await expect(page.getByTestId('list-name')).toHaveText(name)

    await page.goBack()
    await expect(page.getByTestId('my-list-item')).toHaveText(name)
  })

  test('the sidebar button opens the form from another list', async ({ page }) => {
    const user = await withCleanUser(page)
    const list = await insertTestList({ ownerUserId: user.id, name: `PW Open ${randomSuffix()}` })

    await navigateTo(page, `/list/${list.id}`)
    await page.getByTestId('sidebar-create-list').click()
    await expect(page.getByTestId('list-form-dialog')).toBeVisible()
  })
})

test.describe('Creating a list from a news item', () => {
  test.use({ viewport: MOBILE_VIEWPORTS['iphone-se'] })

  test('the new list contains the item', async ({ page }) => {
    const user = await withCleanUser(page)
    const suffix = randomSuffix()
    const topicId = await insertTestTopic({
      name: `PW Quick List Topic ${suffix}`,
      slug: `pw-quick-list-topic-${suffix}`,
      createdById: user.id,
    })
    const feedId = await insertTestRssFeed({ topicId, title: `PW Quick List Feed ${suffix}` })
    await createTestRssFeedItemWithUrl(feedId)

    await navigateTo(page, '/news')
    await page.getByTestId('news-item-show-more-link').first().click()
    await page.getByTestId('rss-feed-item-modal-more-actions-button').click()
    await page.getByTestId('add-to-list-menu-item').click()
    await page.getByTestId('quick-create-list-name').fill(`PW Quick ${suffix}`)
    await page.getByTestId('quick-create-list-submit').press('Enter')

    await expect(
      page.getByTestId('add-to-list-checklist').getByRole('checkbox', { name: suffix }),
    ).toBeChecked()
    await expect(page.getByTestId('quick-create-list-submit')).toBeFocused()
  })
})
