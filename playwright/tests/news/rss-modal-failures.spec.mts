/**
 * Failure matrix for route-backed dialogs: data and navigation faults must never trap the reader.
 *
 * The RSS item dialog (`?rss_item=`) is the only dialog whose open state is a URL. Its openers are
 * the news, video, podcast and followed-feed lists, topic news and latest, community news and a
 * user's item lists. All mount the same `RssFeedItemModal`. Lists that carry the article text step
 * without a request, so the matrix runs through the saved items, where every step loads an article.
 * Other dialogs are held in component state, with no route transition to fail, and are out of scope.
 */
import { createHash } from 'node:crypto'
import { randomSuffix } from '@vouchington/playwright'

import { insertTestRssFeedItem } from '../../../backend/test-helpers/entities/rss-feed-items.mts'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import { newUnreadableEmbedItemId } from '../../../backend/test-helpers/rss-embed-read-fault.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { breakDialogStep } from '../../helpers/route-dialog-faults.mts'
import {
  cleanupTestRssFeedFixture,
  upsertTestArticleUrl,
} from '../../helpers/rss-article-fixture.mts'
import { saveTestArticles } from '../../helpers/save-test-articles.mts'
import { expect, protectPlaywrightHookTimeouts, test, type Page } from '../../helpers/test.mts'

// Old enough that no other test meets these articles at the top of /news.
const PUBLISHED = Date.now() - 45 * 24 * 60 * 60 * 1000
const EXCERPT = 'Article excerpt'
const ERROR = 'An error occurred. Please try again.'

let readerId = ''
let feedId = ''
let topicId = ''
const items: Array<{ id: string; urlId: string; title: string }> = []

const SERVER_FAILURE = [
  {
    pattern: /\/api\/v1\/rss-feed-items\/[\da-f-]{36}$/,
    reason: 'The spec fails the requested article read.',
  },
]

test.describe('RSS item dialog failures', () => {
  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    const topic = await insertTestTopic(`Dialog Faults ${suffix}`, `pw-dialog-faults-${suffix}`)
    topicId = topic.id
    const feed = await insertTestRssFeed(topic.id, `dialog-faults-${suffix}`)
    feedId = feed.id
    // A worker that runs this group again must not keep the deleted articles.
    items.length = 0
    // Newest first, as the list shows them. The third article's own data cannot be read.
    for (const [index, name] of ['First', 'Second', 'Unreadable', 'Last'].entries()) {
      const published = new Date(PUBLISHED - index * 60_000)
      const guid = `pw-dialog-faults-${suffix}-${index}`
      const url = `https://${feed.hostname}/${guid}`
      const title = `${name} article ${suffix}`
      const urlId = await upsertTestArticleUrl({
        url,
        hostnameId: feed.hostnameId,
        pathname: `/${guid}`,
      })
      const id = await insertTestRssFeedItem({
        ...(name === 'Unreadable' && { id: newUnreadableEmbedItemId(published) }),
        createdAt: published,
        rssFeedId: feed.id,
        urlId,
        guid,
        itemData: {
          title,
          description: EXCERPT,
          link: url,
          guid,
          isoDate: published.toISOString(),
        },
        contentSha256: createHash('sha256').update(guid).digest(),
      })
      items.push({ id, urlId, title })
    }
    const reader = await createTestUser()
    readerId = reader.id
    await saveTestArticles(
      reader,
      items.map(item => item.id),
    )
  })

  test.afterAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    for (const item of items) {
      await cleanupTestRssFeedFixture({
        feedId,
        rssItemId: item.id,
        urlId: item.urlId,
        deleteItemSource: true,
        errorContext: 'rss-modal-failures cleanup failed',
      })
    }
    await cleanupTestRssFeedFixture({ topicId, errorContext: 'rss-modal-failures cleanup failed' })
  })

  const opener = (page: Page, index: number) =>
    page
      .getByTestId('news-item-card')
      .filter({ hasText: items[index]!.title })
      .getByRole('link', { name: EXCERPT, exact: true })

  async function openItem(page: Page, index: number) {
    await loginAsUser(page, readerId)
    await navigateTo(page, '/my/news-items/saved')
    await opener(page, index).click()
    const dialog = page.getByTestId('rss-feed-item-modal')
    await expect(dialog).toContainText(items[index]!.title)
    return dialog
  }

  async function expectDismissed(page: Page, openedFrom: number) {
    await expect(page.getByTestId('rss-feed-item-modal')).toBeHidden()
    await expect(page).not.toHaveURL(/rss_item=/)
    await expect(opener(page, openedFrom)).toBeFocused()
  }

  // The list still works: the same article opens again.
  async function expectReopens(page: Page, index: number) {
    await opener(page, index).click()
    await expect(page.getByTestId('rss-feed-item-modal')).toContainText(items[index]!.title)
  }

  const next = 'rss-feed-item-modal-next-button'
  const previous = 'rss-feed-item-modal-previous-button'
  // Transport faults step between readable articles, so a retry can succeed.
  const transportCases = [
    {
      kind: 'stalled',
      button: previous,
      from: 1,
      title: 'Previous survives a stalled step and retries',
    },
    { kind: 'stalled', button: next, from: 0, title: 'Next survives a stalled step and retries' },
    {
      kind: 'aborted',
      button: next,
      from: 0,
      title: 'Next survives an aborted step and retries',
    },
    {
      kind: 'aborted',
      button: previous,
      from: 1,
      title: 'Previous survives an aborted step and retries',
    },
    { kind: 'unavailable', button: next, from: 0, title: 'Next survives a 503 and retries' },
    {
      kind: 'unavailable',
      button: previous,
      from: 1,
      title: 'Previous survives a 503 and retries',
    },
  ] as const
  // Each neighbor of the unreadable article steps into it.
  const dataCases = [
    { button: next, from: 1, title: 'Next keeps the article and offers the step again' },
    { button: previous, from: 3, title: 'Previous keeps the article and offers the step again' },
  ]

  test.describe('broken navigation', () => {
    test.use({
      allowErrorToasts: 'The broken transition reports a load failure.',
      expectedServerErrors: SERVER_FAILURE,
    })

    for (const { kind, button, from, title } of transportCases) {
      test(title, async ({ page }) => {
        const dialog = await openItem(page, from)
        const openUrl = page.url()
        const fault = await breakDialogStep(
          page,
          items[button === next ? from + 1 : from - 1]!.id,
          kind,
        )

        await dialog.getByTestId(button).click()
        await expect(dialog.getByRole('alert')).toHaveText(ERROR)
        expect(fault.hits()).toBe(1)
        await expect(page).toHaveURL(openUrl)
        await expect(dialog).toContainText(items[from]!.title)
        await expect(dialog.getByTestId(button)).toBeEnabled()

        await dialog.getByTestId(button).click()
        await expect(page).not.toHaveURL(openUrl)
        await expect(dialog).toContainText(items[button === next ? from + 1 : from - 1]!.title)
        await expect(dialog.getByRole('alert')).toHaveCount(0)
        await fault.clear()
      })
    }
  })

  test.describe('unreadable article data', () => {
    test.use({
      allowErrorToasts: 'The server cannot read the next article.',
      expectedServerErrors: SERVER_FAILURE,
    })

    for (const { button, from, title } of dataCases) {
      test(title, async ({ page }) => {
        const dialog = await openItem(page, from)
        const openUrl = page.url()

        await dialog.getByTestId(button).click()
        await expect(dialog.getByRole('alert')).toHaveText(ERROR)
        await expect(page).toHaveURL(openUrl)
        await expect(dialog).toContainText(items[from]!.title)
        await expect(dialog.getByTestId(button)).toBeEnabled()
      })
    }
  })

  const dismissals = [
    {
      afterData: 'the close button works after unreadable article data',
      dismiss: (page: Page) =>
        page
          .getByTestId('rss-feed-item-modal')
          .getByRole('button', { name: 'Close', exact: true })
          .click(),
    },
    {
      afterData: 'Escape works after unreadable article data',
      dismiss: (page: Page) => page.keyboard.press('Escape'),
    },
  ]

  test.describe('dismissal', () => {
    test.use({
      allowErrorToasts: 'A failed step is dismissed.',
      expectedServerErrors: SERVER_FAILURE,
    })

    const stepCases = [
      {
        kind: 'aborted',
        ...dismissals[0]!,
        title: 'the close button works during an aborted step',
      },
      { kind: 'aborted', ...dismissals[1]!, title: 'Escape works during an aborted step' },
      { kind: 'stalled', ...dismissals[0]!, title: 'the close button works during a stalled step' },
      { kind: 'stalled', ...dismissals[1]!, title: 'Escape works during a stalled step' },
    ] as const

    for (const { kind, dismiss, title } of stepCases) {
      test(title, async ({ page }) => {
        const dialog = await openItem(page, 0)
        const fault = await breakDialogStep(page, items[1]!.id, kind)
        await dialog.getByTestId(next).click()
        await expect.poll(() => fault.hits()).toBe(1)

        // Dismissal must not wait for the broken step, so the fault is still in place here.
        await dismiss(page)
        await expectDismissed(page, 0)
        await fault.clear()
        await expectReopens(page, 0)
      })
    }

    for (const { dismiss, afterData } of dismissals) {
      test(afterData, async ({ page }) => {
        const dialog = await openItem(page, 1)
        await dialog.getByTestId(next).click()
        await expect(dialog.getByRole('alert')).toHaveText(ERROR)

        await dismiss(page)
        await expectDismissed(page, 1)
        await expectReopens(page, 1)
      })
    }
  })
})
