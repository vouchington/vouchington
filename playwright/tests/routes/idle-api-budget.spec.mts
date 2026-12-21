import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { navigateTo } from '../../helpers/hydration.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { expect, test, type Page } from '../../helpers/test.mts'

async function sourcePath() {
  const suffix = randomSuffix()
  const topic = await insertTestTopic(`Idle source ${suffix}`, `idle-source-${suffix}`, 'rss_feed')
  return `/source/${topic.id}/posts`
}

async function overBudgetRequests(page: Page, path: string) {
  const counts = new Map<string, number>()
  await page.clock.install()
  page.on('request', request => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/')) counts.set(pathname, (counts.get(pathname) ?? 0) + 1)
  })
  await navigateTo(page, path)
  await expect(page.getByRole('main')).toBeVisible()
  if (path === '/admin/queues') {
    await expect(page.getByTestId('queues-heading')).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Live updates' })).not.toBeChecked()
  }
  await page.clock.runFor(95_000)
  return [...counts].filter(([endpoint, count]) => {
    // One initial read plus at most three polls at the 30-second floor in 95 seconds.
    if (endpoint === '/api/v1/my/notifications/unread') return count > 4
    if (endpoint === '/api/v1/hacker-news-config' || endpoint === '/api/v1/mq/stream')
      return count > 0
    return count > 2
  })
}

test.describe('Idle browser API budget', () => {
  test('feed', async ({ page }) => {
    expect(await overBudgetRequests(page, '/feed/posts')).toStrictEqual([])
  })

  test('news', async ({ page }) => {
    expect(await overBudgetRequests(page, '/feed/news')).toStrictEqual([])
  })

  test('source', async ({ page }) => {
    expect(await overBudgetRequests(page, await sourcePath())).toStrictEqual([])
  })

  test('post', async ({ page }) => {
    expect(
      await overBudgetRequests(page, '/discussion/019c64e6-f720-7001-a001-000000000001'),
    ).toStrictEqual([])
  })
})

test.describe('Idle admin API budget', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('queues', async ({ page }) => {
    expect(await overBudgetRequests(page, '/admin/queues')).toStrictEqual([])
  })
})
