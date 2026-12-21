import { navigateTo } from '../../helpers/hydration.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCuratedAsideItem,
} from '../../../backend/test-helpers/index.mts'
import { test, expect } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'

async function seedCommunityPair() {
  const suffix = randomSuffix()
  const admin = await createTestUser({
    username: `pw-curated-asides-admin-${suffix}`,
    administrator: true,
  })
  const base = -30_000 + (Number.parseInt(suffix.slice(0, 6), 16) % 1000) * 2
  const names = [
    `PW Curated Community First ${suffix}`,
    `PW Curated Community Second ${suffix}`,
  ] as const
  for (const [index, name] of names.entries()) {
    const community = await insertTestCommunity({
      createdById: admin.id,
      name,
      slug: `pw-curated-community-${index}-${suffix}`,
    })
    await insertTestCuratedAsideItem({
      asideType: 'community',
      entityId: community.id,
      position: base + index,
      createdById: admin.id,
    })
  }
  return names
}

test.describe('Curated Asides admin page', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('unauthenticated user is redirected away from /curated-asides/topics', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/curated-asides/topics')
    await expect(page).toHaveURL(/\/$/)
  })

  test.describe('as admin', () => {
    test('shows URL-backed tab navigation and inline autocomplete form', async ({ page }) => {
      await navigateTo(page, '/curated-asides/topics')
      await expect(page.getByTestId('curated-asides-page')).toBeVisible()
      await expect(page).toHaveURL(/\/curated-asides\/topics$/)
      await expect(page.getByRole('tab', { name: 'Topics' })).toBeVisible()
      await expect(page.getByRole('tab', { name: 'Sources' })).toBeVisible()
      await expect(page.getByRole('tab', { name: 'Communities' })).toBeVisible()
      await expect(page.getByTestId('curated-aside-add-form')).toBeVisible()
      await expect(page.getByTestId('curated-aside-entity-autocomplete')).toBeVisible()
      await expect(page.getByTestId('curated-aside-add-submit')).toBeDisabled()
      await expect(page.getByTestId('add-curated-item-dialog-trigger')).toHaveCount(0)
    })

    test('renders entity labels without position or UUID columns', async ({ page }) => {
      const suffix = randomSuffix()
      const admin = await createTestUser({ administrator: true })
      const topicName = `PW Curated Topic ${suffix}`
      const topic = await insertTestTopic(topicName, `pw-curated-topic-${suffix}`)
      await insertTestCuratedAsideItem({
        asideType: 'topic',
        entityId: topic.id,
        createdById: admin.id,
      })
      await navigateTo(page, '/curated-asides/topics')
      const row = page.getByTestId('curated-item-row').filter({ hasText: topicName })
      await expect(page.getByTestId('curated-items-table')).toBeVisible()
      await expect(row).toBeVisible()
      await expect(row.getByTestId('curated-item-label')).toHaveText(topicName)
      await expect(row.getByTestId('curated-item-drag-handle')).toBeVisible()
      await expect(row.getByTestId('curated-item-delete')).toBeVisible()
      await expect(page.getByText('Position')).toHaveCount(0)
      await expect(page.getByText('Entity UUID')).toHaveCount(0)
    })

    test('loads and renders tabs from URL state', async ({ page }) => {
      const suffix = randomSuffix()
      const admin = await createTestUser({ administrator: true })
      const topic = await insertTestTopic(
        `PW Source ${suffix}`,
        `pw-curated-source-topic-${suffix}`,
      )
      const source = await insertTestRssFeed(topic.id, `pw-curated-source-${suffix}`)
      await insertTestCuratedAsideItem({
        asideType: 'source',
        entityId: source.id,
        createdById: admin.id,
      })
      await navigateTo(page, '/curated-asides/topics')
      await page.getByRole('tab', { name: 'Sources' }).click()
      await expect(page).toHaveURL(/\/curated-asides\/sources$/)
      await expect(
        page
          .getByTestId('curated-item-row')
          .filter({ hasText: `Test Feed pw-curated-source-${suffix}` }),
      ).toBeVisible()
    })

    test('adds a curated topic from the inline autocomplete', async ({ page }) => {
      const suffix = randomSuffix()
      const addTopicName = `PW Curated Topic Add ${suffix}`
      await insertTestTopic(addTopicName, `pw-curated-topic-add-${suffix}`)
      await navigateTo(page, '/curated-asides/topics')
      const topicSearch = page.waitForResponse(response => {
        return response.url().includes('/api/v1/topics') && response.status() === 200
      })
      await page.getByTestId('curated-aside-entity-autocomplete').fill(addTopicName)
      await topicSearch

      const option = page
        .getByTestId('curated-aside-entity-option')
        .filter({ hasText: addTopicName })
      await expect(option).toBeVisible()
      await option.click()

      await expect(
        page.getByTestId('curated-item-row').filter({ hasText: addTopicName }),
      ).toBeVisible()
    })

    test('reorders curated items with up and down buttons', async ({ page }) => {
      // Only this test writes communities. The autocomplete test writes topics in parallel.
      const [first, second] = await seedCommunityPair()
      await navigateTo(page, '/curated-asides/topics')
      await page.getByRole('tab', { name: 'Communities' }).click()
      await expect(page).toHaveURL(/\/curated-asides\/communities$/)
      const labels = page.getByTestId('curated-item-label')
      const pair = labels.filter({ hasText: first }).or(labels.filter({ hasText: second }))
      const secondRow = page.getByTestId('curated-item-row').filter({ hasText: second })
      await expect(pair).toHaveText([first, second])

      const waitForOrder = () =>
        page.waitForResponse(
          response =>
            response.request().method() === 'PUT' &&
            response.url().endsWith('/api/v1/curated-aside-items/order'),
        )
      const up = waitForOrder()
      await secondRow.getByTestId('curated-item-move-up').click()
      expect((await up).status()).toBe(204)
      await expect(pair).toHaveText([second, first])

      const down = waitForOrder()
      await secondRow.getByTestId('curated-item-move-down').click()
      expect((await down).status()).toBe(204)
      await expect(pair).toHaveText([first, second])
    })
  })
})
