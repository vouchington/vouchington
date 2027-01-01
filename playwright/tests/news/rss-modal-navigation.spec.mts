import { randomSuffix } from '@vouchington/playwright'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import {
  createTestStoryMembers,
  setTestStoryMemberDescription,
  setTestStoryMemberTitle,
} from '../../../backend/test-helpers/entities/story-member-pages.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { saveTestArticles } from '../../helpers/save-test-articles.mts'
import { searchNews } from '../../helpers/search-news.mts'
import { expect, test, type Page } from '../../helpers/test.mts'

const ERROR = 'An error occurred. Please try again.'

async function seedStory(title: string, members: number) {
  const { itemIds } = await createTestStoryMembers(members)
  await setTestStoryMemberTitle(itemIds[0]!, title)
  return itemIds[0]!
}

/** Three single articles, newest first. */
async function seedArticles(title: string) {
  const ids: string[] = []
  for (let index = 0; index < 3; index++) ids.unshift(await seedStory(title, 1))
  return ids
}

const opener = (page: Page, itemId: string) =>
  page.locator(`[data-pw="news-item-show-more-link"][href*="${itemId}"]`)

const showsArticle = (itemId: string) => (url: URL) => url.searchParams.get('rss_item') === itemId

test('the news list opens and steps through articles without a request', async ({ page }) => {
  const title = `Listed article browser ${randomSuffix()}`
  const [first, second] = await seedArticles(title)
  const reader = await createTestUser()
  await loginAsUser(page, reader.id)
  await navigateTo(page, '/news')
  await searchNews(page, title)
  await expect(opener(page, first!)).toBeVisible()
  const listUrl = page.url()

  // An article read, or Next.js rendering the page again for the new URL.
  const articleRequests: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (
      /\/api\/v1\/rss-feed-items\/[\da-f-]{36}$/.test(url.pathname) ||
      url.searchParams.has('rss_item')
    ) {
      articleRequests.push(request.url())
    }
  })

  await opener(page, first!).click()
  const dialog = page.getByTestId('rss-feed-item-modal')
  await expect(dialog).toContainText(title)
  await expect(page).toHaveURL(showsArticle(first!))
  await dialog.getByTestId('rss-feed-item-modal-next-button').click()
  await expect(page).toHaveURL(showsArticle(second!))
  await dialog.getByTestId('rss-feed-item-modal-previous-button').click()
  await expect(page).toHaveURL(showsArticle(first!))
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(listUrl)
  await expect(opener(page, first!)).toBeFocused()

  await opener(page, second!).click()
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(listUrl)
  expect(articleRequests).toStrictEqual([])
})

test.describe('a list that loads each article', () => {
  test.use({ allowErrorToasts: 'The intercepted navigation reports a load failure.' })

  // These cards open from the excerpt; they have no Show more link.
  const excerpt = (page: Page, itemId: string) => page.locator(`a[href*="rss_item=${itemId}"]`)

  async function openSaved(page: Page, index: number) {
    const ids = await seedArticles(`Saved article browser ${randomSuffix()}`)
    await Promise.all(ids.map(id => setTestStoryMemberDescription(id, 'Article excerpt')))
    const reader = await createTestUser()
    await saveTestArticles(reader, ids)
    await loginAsUser(page, reader.id)
    await navigateTo(page, '/my/news-items/saved')
    await excerpt(page, ids[index]!).click()
    const dialog = page.getByTestId('rss-feed-item-modal')
    await expect(dialog).toBeVisible()
    await expect(page).toHaveURL(showsArticle(ids[index]!))
    return { dialog, ids }
  }

  test('failed RSS navigation keeps the article open and close works offline', async ({ page }) => {
    const { dialog, ids } = await openSaved(page, 0)
    const original = page.url()
    await page.route('**/api/v1/rss-feed-items/*', route => route.abort('aborted'))
    await dialog.getByTestId('rss-feed-item-modal-next-button').click()
    await expect(dialog.getByRole('alert')).toHaveText(ERROR)
    await expect(page).toHaveURL(original)
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page).not.toHaveURL(/rss_item=/)
    await page.unroute('**/api/v1/rss-feed-items/*')
    await excerpt(page, ids[0]!).click()
    await expect(page).toHaveURL(original)
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('alert')).toHaveCount(0)
  })

  test('hiding an article leaves a way on when the next one fails to load', async ({ page }) => {
    const { dialog } = await openSaved(page, 1)
    const hidden = page.url()
    await page.route('**/api/v1/rss-feed-items/*', route => route.abort('aborted'))
    await dialog.getByTestId('hide-button').click()
    await expect(dialog.getByRole('alert')).toHaveText(ERROR)
    await expect(page).toHaveURL(hidden)
    const previous = dialog.getByTestId('rss-feed-item-modal-previous-button')
    const next = dialog.getByTestId('rss-feed-item-modal-next-button')
    await expect(previous).toBeEnabled()
    await expect(next).toBeEnabled()

    await page.unroute('**/api/v1/rss-feed-items/*')
    await next.click()
    await expect(page).not.toHaveURL(hidden)
    await expect(dialog.getByRole('alert')).toHaveCount(0)
  })
})

test("hiding an expanded story's main article keeps both neighbors reachable", async ({ page }) => {
  const title = `Story hide browser ${randomSuffix()}`
  // Newest first, so the story is listed between the two single articles.
  const older = await seedStory(title, 1)
  await seedStory(title, 3)
  const newer = await seedStory(title, 1)
  const reader = await createTestUser()
  await loginAsUser(page, reader.id)
  await navigateTo(page, '/news')
  await searchNews(page, title)
  const story = page
    .getByTestId('news-item-cluster')
    .filter({ has: page.getByTestId('news-item-cluster-related-toggle') })
  await story.getByTestId('news-item-cluster-related-toggle').click()
  await expect(story.getByTestId('news-item-cluster-related-panel')).toBeVisible()
  await story.getByTestId('news-item-show-more-link').first().click()
  const dialog = page.getByTestId('rss-feed-item-modal')
  await expect(dialog).toBeVisible()
  const main = page.url()

  await dialog.getByTestId('hide-button').click()
  await expect(page).not.toHaveURL(main)
  const previous = dialog.getByTestId('rss-feed-item-modal-previous-button')
  const next = dialog.getByTestId('rss-feed-item-modal-next-button')
  await expect(previous).toBeEnabled()
  await expect(next).toBeEnabled()
  await next.click()
  await expect(page).toHaveURL(new RegExp(`rss_item=${older}`))
  await previous.click()
  await expect(page).toHaveURL(new RegExp(`rss_item=${newer}`))
})
