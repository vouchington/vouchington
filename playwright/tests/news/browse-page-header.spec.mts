import { test, expect } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

test.describe('BrowsePageHeader', () => {
  test('all-items dropdown navigates between News, Videos, and Podcast Episodes', async ({
    page,
  }) => {
    await navigateTo(page, '/news')

    const heading = page.getByTestId('browse-page-heading')
    const trigger = page.getByTestId('browse-title-dropdown-trigger')

    await expect(heading).toContainText('News')
    await expect(page.getByTestId('browse-page-description')).toBeVisible()
    await expect(trigger).toBeVisible()

    await trigger.click()
    await expect(page.getByRole('menuitem', { name: 'News' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await page.getByRole('menuitem', { name: 'Videos' }).click()
    await expect(page).toHaveURL('/videos')
    await expect(heading).toContainText('Videos')

    await trigger.click()
    await page.getByRole('menuitem', { name: 'Podcast Episodes' }).click()
    await expect(page).toHaveURL('/podcast-episodes')
    await expect(heading).toContainText('Podcast Episodes')
  })

  test('all-sources dropdown navigates between News Sources, Channels, and Podcasts', async ({
    page,
  }) => {
    await navigateTo(page, '/news-sources')

    const heading = page.getByTestId('browse-page-heading')
    const trigger = page.getByTestId('browse-title-dropdown-trigger')

    await expect(heading).toContainText('News Sources')
    await expect(page.getByTestId('browse-page-description')).toBeVisible()
    await expect(trigger).toBeVisible()

    await trigger.click()
    await page.getByRole('menuitem', { name: 'Channels' }).click()
    await expect(page).toHaveURL('/channels')
    await expect(heading).toContainText('Channels')

    await trigger.click()
    await page.getByRole('menuitem', { name: 'Podcasts' }).click()
    await expect(page).toHaveURL('/podcasts')
    await expect(heading).toContainText('Podcasts')
  })
})
