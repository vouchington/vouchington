import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { openRadixDropdown, requireTestValue } from 'vouchington-tooling/playwright'
import { readFileSync } from 'node:fs'

test.describe('Personal source collections', () => {
  test('empty channels collection opens the add-channel dialog', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/my/channels')
    await expect(page.getByTestId('empty-state-title')).toHaveText('No channels followed')
    await page.getByTestId('add-source-button').click()
    await expect(page.getByTestId('add-source-dialog-title')).toHaveText('Add a channel')
    await expect(page.getByLabel('Channel URL')).toBeEditable()
    await page.keyboard.press('Escape')
  })

  test('empty podcasts collection opens the add-podcast dialog', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/my/podcasts')
    await expect(page.getByTestId('empty-state-title')).toHaveText('No podcasts followed')
    await page.getByTestId('add-source-button').click()
    await expect(page.getByTestId('add-source-dialog-title')).toHaveText('Add a podcast')
    await expect(page.getByLabel('Podcast RSS URL')).toBeEditable()
    await page.keyboard.press('Escape')
  })

  test('empty news sources collection opens the add-news-source dialog', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/my/news-sources')
    await expect(page.getByTestId('empty-state-title')).toHaveText('No news sources followed')
    await page.getByTestId('add-source-button').click()
    await expect(page.getByTestId('add-source-dialog-title')).toHaveText('Add a news source')
    await expect(page.getByLabel('Feed URL')).toBeEditable()
    await page.keyboard.press('Escape')
  })

  test('country preference persists after reloading language settings', async ({ page }) => {
    const user = await withCleanUser(page)
    await navigateTo(page, '/my/language')

    const country = page.getByRole('combobox', { name: 'Country', exact: true })
    await expect(country).toBeVisible()
    await openRadixDropdown(country)
    const persisted = page.waitForResponse(
      response =>
        response.url().includes(`/api/v1/users/${user.id}`) &&
        response.request().method() === 'PATCH' &&
        response.ok(),
    )
    const canadaOption = page.getByRole('option', { name: 'Canada', exact: true })
    await expect(canadaOption).toBeAttached()
    await canadaOption.click()
    await persisted
    await expect(page).toHaveURL('/my/language')
    await reloadPage(page)
    await page.waitForLoadState('load')
    await waitForBelowFoldHydration(page)
    await expect(page).toHaveURL('/my/language')
    await expect(country).toHaveText('Canada')
  })

  test('all-source export applies the type selected in the hydrated form', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/my/sources/import-export')
    const type = page.getByTestId('import-export-type-select')
    await type.click()
    await page.getByRole('option', { name: 'Podcasts', exact: true }).click()
    await expect(type).toContainText('Podcasts')
    const exported = page.waitForEvent('download')
    await page.getByTestId('export-opml-button').click()
    const download = await exported
    const path = requireTestValue(await download.path(), 'Export download path missing')
    expect(readFileSync(path, 'utf8')).toContain('<opml')
  })
})
