import { test, expect, type Page } from '../../helpers/test.mts'
import { navigateTo, randomSuffix, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'
import {
  insertTestLinkPostWithCrawl,
  insertTestLinkPostBare,
  insertTestLinkPostWithVideoUrl,
} from '../../../backend/test-helpers/entities/link-posts.mts'
import {
  insertTestLinkPostWithAudio,
  insertTestLinkPostWithPodcastEpisode,
} from '../../../backend/test-helpers/entities/rss-feed-link-posts.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

async function searchAndOpenLinkPost(page: Page, title: string, slug: string): Promise<void> {
  const searchInput = page.getByTestId('list-filters-search-input')
  await expect(searchInput).toBeVisible()
  await searchInput.fill(title)
  await searchInput.press('Enter')

  await expect(page).toHaveURL(url => url.searchParams.get('q') === title)

  const card = page.getByTestId('post-card-root').and(page.locator(`[data-post-slug="${slug}"]`))
  await expect(card).toBeVisible()
  await card.getByTestId('post-card-title-link').click()

  await expect(page).toHaveURL(`/link/${slug}`)
}

test('link post with article embed shows article embed', async ({ page }) => {
  const suffix = randomSuffix()
  const title = `Link Article ${suffix}`
  const crawlTitle = `Test Article Link Post ${suffix}`
  const { slug } = await insertTestLinkPostWithCrawl({
    createdById: TEST_USER_ID,
    title,
    crawlTitle,
  })

  await navigateTo(page, '/links')
  await waitForBelowFoldHydration(page)
  await searchAndOpenLinkPost(page, title, slug)

  await expect(page.getByTestId('link-post-article-embed-detail')).toBeVisible()
  const openSourceLink = page.getByTestId('embed-preview-card-open-source')
  await expect(openSourceLink).toBeVisible()
  await expect(openSourceLink).toHaveAttribute('href', /^https:\/\//)
})

test('link post with audio embed shows audio embed', async ({ page }) => {
  const suffix = randomSuffix()
  const title = `Link Audio ${suffix}`
  const { slug } = await insertTestLinkPostWithAudio({
    createdById: TEST_USER_ID,
    title,
  })

  await navigateTo(page, '/links')
  await waitForBelowFoldHydration(page)
  await searchAndOpenLinkPost(page, title, slug)

  const audioEmbed = page.getByTestId('link-post-audio-embed')
  await expect(audioEmbed).toBeVisible()
  await expect(audioEmbed.locator('audio')).toBeAttached()
})

test('link post with no crawl data shows bare source URL link', async ({ page }) => {
  const suffix = randomSuffix()
  const title = `Link Bare ${suffix}`
  const { slug } = await insertTestLinkPostBare({
    createdById: TEST_USER_ID,
    title,
  })

  await navigateTo(page, '/links')
  await waitForBelowFoldHydration(page)
  await searchAndOpenLinkPost(page, title, slug)

  const sourceUrlLink = page.getByTestId('link-post-source-url')
  await expect(sourceUrlLink).toBeVisible()
  await expect(sourceUrlLink).toHaveAttribute('href', /^https:\/\//)
})

test('link post with YouTube URL shows video embed', async ({ page }) => {
  const suffix = randomSuffix()
  const title = `Link Video ${suffix}`
  const { slug } = await insertTestLinkPostWithVideoUrl({
    createdById: TEST_USER_ID,
    title,
  })

  await navigateTo(page, `/link/${slug}`)
  await waitForBelowFoldHydration(page)

  const videoEmbed = page.getByTestId('link-post-video-embed')
  await expect(videoEmbed).toBeVisible()
  const playButton = page.getByTestId('video-embed-play-button')
  await expect(playButton).toBeEnabled()
  await playButton.click()

  const iframe = videoEmbed.locator('iframe')
  await expect(iframe).toBeVisible()
  await expect(iframe).toHaveAttribute('src', /youtube-nocookie\.com\/embed\//)
})

test('link post with podcast episode shows podcast embed and mini player', async ({ page }) => {
  const suffix = randomSuffix()
  const title = `Link Podcast ${suffix}`
  const { slug } = await insertTestLinkPostWithPodcastEpisode({
    createdById: TEST_USER_ID,
    title,
  })

  // Seeded enclosure URL uses an unresolvable example-<suffix>.com hostname; intercept before playback.
  await page.route(/^https:\/\/example-[^/]+\.com\/.*\.mp3$/, route =>
    route.fulfill({ status: 200, contentType: 'audio/mpeg', body: '' }),
  )

  await navigateTo(page, `/link/${slug}`)
  await waitForBelowFoldHydration(page)

  await expect(page.getByTestId('post-detail-heading')).toContainText(title)
  await expect(page.getByTestId('link-post-podcast-embed')).toBeVisible()

  await page.getByTestId('podcast-episode-player-play-episode').click()
  const miniPlayer = page.getByTestId('podcast-mini-player')
  await expect(miniPlayer).toBeVisible()
  // insertTestLinkPostWithPodcastEpisode leaves rss_feed_items.data empty, so embed falls back to 'Podcast episode'.
  await expect(page.getByTestId('podcast-mini-player-title')).toContainText('Podcast episode')

  await page.getByTestId('podcast-mini-player-close').click()
  await expect(miniPlayer).toBeHidden()
})
