import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestEmptyReferralProgram } from '../../helpers/insert-test-referral-program.mts'

type TopicTab = 'posts' | 'reviews' | 'experiences' | 'latest' | 'news'

// Route literals stay in navigateTo calls so route coverage sees them.
test.describe('Typed topic list route families', () => {
  test.describe('bank_account keeps its empty list, topic identity and selected navigation', () => {
    const topic = { id: '', name: '' }

    test.beforeAll(async () => {
      protectPlaywrightHookTimeouts(test.info())
      const suffix = randomSuffix()
      const name = `Route bank_account ${suffix}`
      const { id } = await insertTestTopic(name, `route-bank-account-${suffix}`, 'bank_account')
      Object.assign(topic, { id, name })
    })

    test('/', async ({ page }) => {
      await navigateTo(page, `/bank-account/${topic.id}`)
      await expectEmptyTopicTab(page, topic.name, 'posts')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/posts', async ({ page }) => {
      await navigateTo(page, `/bank-account/${topic.id}/posts`)
      await expectEmptyTopicTab(page, topic.name, 'posts')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/discussions', async ({ page }) => {
      await navigateTo(page, `/bank-account/${topic.id}/discussions`)
      await expectEmptyTopicTab(page, topic.name, 'posts')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/reviews', async ({ page }) => {
      await navigateTo(page, `/bank-account/${topic.id}/reviews`)
      await expectEmptyTopicTab(page, topic.name, 'reviews')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/experiences', async ({ page }) => {
      await navigateTo(page, `/bank-account/${topic.id}/experiences`)
      await expectEmptyTopicTab(page, topic.name, 'experiences')
      await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveCount(0)
    })

    test('/latest', async ({ page }) => {
      await navigateTo(page, `/bank-account/${topic.id}/latest`)
      await expectEmptyTopicTab(page, topic.name, 'latest')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/news', async ({ page }) => {
      await navigateTo(page, `/bank-account/${topic.id}/news`)
      await expectEmptyTopicTab(page, topic.name, 'news')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })
  })

  test.describe('rewards_program keeps its empty list, topic identity and selected navigation', () => {
    const topic = { id: '', name: '' }

    test.beforeAll(async () => {
      protectPlaywrightHookTimeouts(test.info())
      const suffix = randomSuffix()
      const name = `Route rewards_program ${suffix}`
      const { id } = await insertTestTopic(
        name,
        `route-rewards-program-${suffix}`,
        'rewards_program',
      )
      Object.assign(topic, { id, name })
    })

    test('/', async ({ page }) => {
      await navigateTo(page, `/rewards-program/${topic.id}`)
      await expectEmptyTopicTab(page, topic.name, 'posts')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/discussions', async ({ page }) => {
      await navigateTo(page, `/rewards-program/${topic.id}/discussions`)
      await expectEmptyTopicTab(page, topic.name, 'posts')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/latest', async ({ page }) => {
      await navigateTo(page, `/rewards-program/${topic.id}/latest`)
      await expectEmptyTopicTab(page, topic.name, 'latest')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/news', async ({ page }) => {
      await navigateTo(page, `/rewards-program/${topic.id}/news`)
      await expectEmptyTopicTab(page, topic.name, 'news')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })
  })

  test.describe('rewards_program_status keeps its empty list, topic identity and selected navigation', () => {
    const topic = { id: '', name: '' }

    test.beforeAll(async () => {
      protectPlaywrightHookTimeouts(test.info())
      const suffix = randomSuffix()
      const name = `Route rewards_program_status ${suffix}`
      const { id } = await insertTestTopic(
        name,
        `route-rewards-program-status-${suffix}`,
        'rewards_program_status',
      )
      Object.assign(topic, { id, name })
    })

    test('/', async ({ page }) => {
      await navigateTo(page, `/rewards-program-status/${topic.id}`)
      await expectEmptyTopicTab(page, topic.name, 'posts')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/discussions', async ({ page }) => {
      await navigateTo(page, `/rewards-program-status/${topic.id}/discussions`)
      await expectEmptyTopicTab(page, topic.name, 'posts')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/reviews', async ({ page }) => {
      await navigateTo(page, `/rewards-program-status/${topic.id}/reviews`)
      await expectEmptyTopicTab(page, topic.name, 'reviews')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/experiences', async ({ page }) => {
      await navigateTo(page, `/rewards-program-status/${topic.id}/experiences`)
      await expectEmptyTopicTab(page, topic.name, 'experiences')
      await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveCount(0)
    })

    test('/latest', async ({ page }) => {
      await navigateTo(page, `/rewards-program-status/${topic.id}/latest`)
      await expectEmptyTopicTab(page, topic.name, 'latest')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/news', async ({ page }) => {
      await navigateTo(page, `/rewards-program-status/${topic.id}/news`)
      await expectEmptyTopicTab(page, topic.name, 'news')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })
  })

  test.describe('referral_program keeps its empty list, topic identity and selected navigation', () => {
    const topic = { id: '', name: '' }

    test.beforeAll(async () => {
      protectPlaywrightHookTimeouts(test.info())
      const suffix = randomSuffix()
      const { topicId } = await insertTestEmptyReferralProgram(suffix)
      Object.assign(topic, { id: topicId, name: `Playwright Referral Program Empty ${suffix}` })
    })

    test('/reviews', async ({ page }) => {
      await navigateTo(page, `/referral-program/${topic.id}/reviews`)
      await expectEmptyTopicTab(page, topic.name, 'reviews')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/experiences', async ({ page }) => {
      await navigateTo(page, `/referral-program/${topic.id}/experiences`)
      await expectEmptyTopicTab(page, topic.name, 'experiences')
      await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveCount(0)
    })

    test('/latest', async ({ page }) => {
      await navigateTo(page, `/referral-program/${topic.id}/latest`)
      await expectEmptyTopicTab(page, topic.name, 'latest', 'referral-links')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/news', async ({ page }) => {
      await navigateTo(page, `/referral-program/${topic.id}/news`)
      await expectEmptyTopicTab(page, topic.name, 'news')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })
  })

  test.describe('topic keeps its empty list, topic identity and selected navigation', () => {
    const topic = { id: '', name: '' }

    test.beforeAll(async () => {
      protectPlaywrightHookTimeouts(test.info())
      const suffix = randomSuffix()
      const name = `Route topic ${suffix}`
      const { id } = await insertTestTopic(name, `route-topic-${suffix}`, 'topic')
      Object.assign(topic, { id, name })
    })

    test('/experiences', async ({ page }) => {
      await navigateTo(page, `/topic/${topic.id}/experiences`)
      await expectEmptyTopicTab(page, topic.name, 'experiences')
      await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveCount(0)
    })

    test('/latest', async ({ page }) => {
      await navigateTo(page, `/topic/${topic.id}/latest`)
      await expectEmptyTopicTab(page, topic.name, 'latest')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/news', async ({ page }) => {
      await navigateTo(page, `/topic/${topic.id}/news`)
      await expectEmptyTopicTab(page, topic.name, 'news')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })
  })

  test.describe('rss_feed keeps its empty list, topic identity and selected navigation', () => {
    const topic = { id: '', name: '' }

    test.beforeAll(async () => {
      protectPlaywrightHookTimeouts(test.info())
      const suffix = randomSuffix()
      const name = `Route rss_feed ${suffix}`
      const { id } = await insertTestTopic(name, `route-rss-feed-${suffix}`, 'rss_feed')
      Object.assign(topic, { id, name })
    })

    test('/discussions', async ({ page }) => {
      await navigateTo(page, `/source/${topic.id}/discussions`)
      await expectEmptyTopicTab(page, topic.name, 'posts')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/reviews', async ({ page }) => {
      await navigateTo(page, `/source/${topic.id}/reviews`)
      await expectEmptyTopicTab(page, topic.name, 'reviews')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })

    test('/experiences', async ({ page }) => {
      await navigateTo(page, `/source/${topic.id}/experiences`)
      await expectEmptyTopicTab(page, topic.name, 'experiences')
      await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveCount(0)
    })

    test('/news', async ({ page }) => {
      await navigateTo(page, `/source/${topic.id}/news`)
      await expectEmptyTopicTab(page, topic.name, 'news')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(topic.name)
    })
  })
})

async function expectEmptyTopicTab(
  page: Page,
  name: string,
  tab: TopicTab,
  rootTab = 'posts',
): Promise<void> {
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name)
  const tabs = {
    posts: 'topic-detail-tab-posts',
    reviews: 'topic-detail-tab-reviews',
    latest: 'topic-detail-tab-latest',
    news: 'topic-detail-tab-news',
  }
  if (tab !== 'experiences') {
    await expect(page.getByTestId(tabs[tab])).toHaveAttribute('aria-current', 'page')
  }
  const emptyTitles = {
    posts: 'No posts found',
    reviews: 'No posts found',
    experiences: 'No experiences found',
    latest: 'No news found',
    news: 'No news found',
  }
  await expect(page.getByTestId('empty-state-title')).toHaveText(emptyTitles[tab])
  if (tab === 'posts') await expect(page).toHaveURL(/\/posts$/)
  if (tab !== 'latest') {
    const search = page.getByTestId('list-filters-search-input')
    await search.fill('route-owned-empty-query')
    await search.press('Enter')
    await expect
      .poll(() => new URL(page.url()).searchParams.get('q'))
      .toBe('route-owned-empty-query')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name)
  } else {
    await page.getByRole('heading', { level: 1 }).getByRole('link', { name, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/${rootTab}$`))
    await expect(page.getByTestId(`topic-detail-tab-${rootTab}`)).toHaveAttribute(
      'aria-current',
      'page',
    )
  }
}
