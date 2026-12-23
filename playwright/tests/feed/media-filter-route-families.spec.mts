import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { expectActiveFeedSubFilter, selectFeedSubFilter } from '../../helpers/feed-navigation.mts'

test.describe('Media feed filter route families', () => {
  test('podcast filters expose relationship-specific empty states and selected controls', async ({
    page,
  }) => {
    await withCleanUser(page)
    await navigateTo(page, '/feed/podcasts/friends')
    await expectSelectedFilter(page, 'People')
    await expect(page.getByTestId('empty-state-title')).toHaveText('No shared podcast episodes yet')
    await expect(
      page.getByTestId('empty-state').getByRole('link', { name: 'Find Friends' }),
    ).toHaveAttribute('href', '/my/friend-recommendations')

    await selectFeedSubFilter(page, 'Sources')
    await expect(page).toHaveURL('/feed/podcasts/sources')
    await expectSelectedFilter(page, 'Sources')
    await expect(page.getByTestId('empty-state-title')).toHaveText('No podcast episodes yet')
    await expect(
      page.getByTestId('empty-state').getByRole('link', { name: 'Browse Podcasts' }),
    ).toHaveAttribute('href', '/podcasts')

    await selectFeedSubFilter(page, 'Topics')
    await expect(page).toHaveURL('/feed/podcasts/topics')
    await expectSelectedFilter(page, 'Topics')
    await expect(page.getByTestId('empty-state-title')).toHaveText('No podcast episodes yet')
    await expect(
      page.getByTestId('empty-state').getByRole('link', { name: 'Browse Topics' }),
    ).toHaveAttribute('href', '/topics')
  })

  test('video filters expose relationship-specific empty states and selected controls', async ({
    page,
  }) => {
    await withCleanUser(page)
    await navigateTo(page, '/feed/videos/friends')
    await expectSelectedFilter(page, 'People')
    await expect(page.getByTestId('empty-state-title')).toHaveText('No shared videos yet')
    await expect(
      page.getByTestId('empty-state').getByRole('link', { name: 'Find Friends' }),
    ).toHaveAttribute('href', '/my/friend-recommendations')

    await selectFeedSubFilter(page, 'Sources')
    await expect(page).toHaveURL('/feed/videos/sources')
    await expectSelectedFilter(page, 'Sources')
    await expect(page.getByTestId('empty-state-title')).toHaveText('No videos yet')
    await expect(
      page.getByTestId('empty-state').getByRole('link', { name: 'Browse Channels' }),
    ).toHaveAttribute('href', '/channels')

    await selectFeedSubFilter(page, 'Topics')
    await expect(page).toHaveURL('/feed/videos/topics')
    await expectSelectedFilter(page, 'Topics')
    await expect(page.getByTestId('empty-state-title')).toHaveText('No videos yet')
    await expect(
      page.getByTestId('empty-state').getByRole('link', { name: 'Browse Topics' }),
    ).toHaveAttribute('href', '/topics')
  })
})

async function expectSelectedFilter(page: Page, label: string): Promise<void> {
  await expectActiveFeedSubFilter(page, label)
  await expect(page.getByTestId('list-filters-search-input')).toBeVisible()
}
