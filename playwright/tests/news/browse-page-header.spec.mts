import { test, expect } from '../../helpers/test.mts'
import { navigateTo, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'

test.describe('BrowsePageHeader', () => {
  test('all-items dropdown navigates between News, Videos, and Podcast Episodes', async ({
    page,
  }) => {
    await navigateTo(page, '/news')
    await waitForBelowFoldHydration(page)

    const heading = page.getByTestId('browse-page-heading')
    const trigger = page.getByTestId('browse-title-dropdown-trigger')

    await expect(heading).toContainText('News')
    await expect(page.getByTestId('browse-page-description')).toBeVisible()
    await expect(trigger).toBeVisible()
    await expect(trigger).toBeEnabled()

    await trigger.click()
    await expect(page.getByRole('menu')).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'News' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    const videosItem = page.getByRole('menuitem', { name: 'Videos' })
    await expect(videosItem).toBeVisible()
    await videosItem.click()
    await expect(page).toHaveURL('/videos')
    await expect(heading).toContainText('Videos')

    await expect(trigger).toBeVisible()
    await expect(trigger).toBeEnabled()
    await trigger.click()
    await expect(page.getByRole('menu')).toBeVisible()
    const podcastEpisodesItem = page.getByRole('menuitem', { name: 'Podcast Episodes' })
    await expect(podcastEpisodesItem).toBeVisible()
    await podcastEpisodesItem.click()
    await expect(page).toHaveURL('/podcast-episodes')
    await expect(heading).toContainText('Podcast Episodes')
  })

  test('all-sources dropdown navigates between News Sources, Channels, and Podcasts', async ({
    page,
  }) => {
    await navigateTo(page, '/news-sources')
    await waitForBelowFoldHydration(page)

    const heading = page.getByTestId('browse-page-heading')
    const trigger = page.getByTestId('browse-title-dropdown-trigger')

    await expect(heading).toContainText('News Sources')
    await expect(page.getByTestId('browse-page-description')).toBeVisible()
    await expect(trigger).toBeVisible()
    await expect(trigger).toBeEnabled()

    await trigger.click()
    await expect(page.getByRole('menu')).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'News Sources' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    const channelsItem = page.getByRole('menuitem', { name: 'Channels' })
    await expect(channelsItem).toBeVisible()
    await channelsItem.click()
    await expect(page).toHaveURL('/channels')
    await expect(heading).toContainText('Channels')

    await expect(trigger).toBeVisible()
    await expect(trigger).toBeEnabled()
    await trigger.click()
    await expect(page.getByRole('menu')).toBeVisible()
    const podcastsItem = page.getByRole('menuitem', { name: 'Podcasts' })
    await expect(podcastsItem).toBeVisible()
    await podcastsItem.click()
    await expect(page).toHaveURL('/podcasts')
    await expect(heading).toContainText('Podcasts')
  })
})
