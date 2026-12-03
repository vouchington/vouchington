import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import {
  createTestUser,
  insertTestRssFeed,
  insertTestTopic,
} from '../../../backend/test-helpers/index.mts'
import { insertContentProvenanceOAuthClient } from '../../../backend/test-helpers/data-stores/psql/content-provenance.mts'
import {
  renameTestOAuthClient,
  setTestOAuthClientVerified,
} from '../../../backend/test-helpers/entities/oauth-client-management.mts'

// The shared seeded administrator that owns the AUTH_STATE session.
const STAFF_USER_ID = '019f0000-0000-7000-8000-000000000000'

type SeededSource = { topicId: string; title: string }

let suffix = ''
let clientName = ''
let mcpSource: SeededSource
let apiSource: SeededSource
let webSource: SeededSource

// The source page names the feed's provenance once. Its topic row carries a different channel
// and client, so any leak of the topic row onto the page fails the assertions below.
async function seedSource(
  channel: 'mcp' | 'api' | 'web',
  createdById: string,
  oauthClientId: string | null,
  topicOauthClientId: string,
): Promise<SeededSource> {
  const title = `PW Provenance ${suffix} ${channel}`
  const topicId = await insertTestTopic({
    name: title,
    slug: `pw-provenance-${channel}-${suffix}`,
    createdById,
    topicType: 'rss_feed',
    provenance: { createdVia: 'mcp', oauthClientId: topicOauthClientId },
  })
  await insertTestRssFeed({
    topicId,
    title,
    provenance:
      channel === 'web'
        ? { createdVia: 'web', oauthClientId: null }
        : { createdVia: channel, oauthClientId },
  })
  return { topicId, title }
}

async function search(page: Page) {
  const query = `PW Provenance ${suffix}`
  await navigateTo(page, '/sources')
  const searchInput = page.getByRole('combobox', { name: 'Search sources' })
  await searchInput.fill(query)
  await page.getByRole('main').getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page).toHaveURL(
    url => url.pathname === '/sources' && url.searchParams.get('q') === query,
  )
}

const card = (page: Page, { title }: SeededSource) =>
  page.getByTestId('source-list-item').filter({ hasText: title })

const header = (page: Page) => page.getByTestId('topic-detail-header')

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  // Fresh per entry: topic names and slugs and users.username are globally unique.
  suffix = randomSuffix()
  clientName = `Provenance Agent ${suffix}`
  const author = await createTestUser({ username: `pw-provenance-${suffix}` })
  const verifiedClientId = await insertContentProvenanceOAuthClient()
  await renameTestOAuthClient(verifiedClientId, clientName)
  await setTestOAuthClientVerified(verifiedClientId, STAFF_USER_ID)
  const unverifiedClientId = await insertContentProvenanceOAuthClient()
  mcpSource = await seedSource('mcp', author.id, verifiedClientId, unverifiedClientId)
  apiSource = await seedSource('api', author.id, unverifiedClientId, verifiedClientId)
  webSource = await seedSource('web', author.id, null, verifiedClientId)
})

test.describe('Source provenance — public viewers', () => {
  test('cards and source detail label API and MCP feeds once and omit staff-only provenance', async ({
    page,
  }) => {
    await search(page)

    await expect(card(page, mcpSource).getByTestId('source-provenance-badge')).toHaveText(
      `via ${clientName}`,
    )
    await expect(card(page, apiSource).getByTestId('source-provenance-badge')).toHaveText('via API')
    await expect(card(page, webSource)).toBeVisible()
    await expect(card(page, webSource).getByTestId('source-provenance-badge')).toHaveCount(0)
    await expect(page.getByTestId('source-provenance-channel')).toHaveCount(0)

    await card(page, apiSource).getByRole('heading', { level: 2 }).getByRole('link').click()
    await expect(page).toHaveURL(/\/source\//)
    await expect(header(page).getByTestId('source-provenance-badge')).toHaveText('via API')
    await expect(header(page).getByTestId('source-provenance-badge')).toHaveCount(1)
    await expect(header(page).getByTestId('topic-provenance-badge')).toHaveCount(0)
    await expect(header(page).getByTestId('source-provenance-channel')).toHaveCount(0)
    await expect(header(page).getByTestId('source-provenance-client')).toHaveCount(0)
    await expect(header(page).getByTestId('source-provenance-client-verification')).toHaveCount(0)
  })

  test('source detail for a web feed has no provenance badge', async ({ page }) => {
    await search(page)

    await expect(card(page, webSource)).toBeVisible()
    await card(page, webSource).getByRole('heading', { level: 2 }).getByRole('link').click()
    await expect(page).toHaveURL(/\/source\//)
    await expect(header(page)).toBeVisible()
    await expect(header(page).getByTestId('source-provenance-badge')).toHaveCount(0)
    await expect(header(page).getByTestId('topic-provenance-badge')).toHaveCount(0)
  })
})

test.describe('Source provenance — staff viewers', () => {
  test.use({ storageState: AUTH_STATE })

  test('cards show raw channels without client and verified feed detail names its OAuth client', async ({
    page,
  }) => {
    await search(page)

    await expect(card(page, mcpSource).getByTestId('source-provenance-channel')).toHaveText(
      'Channel: mcp',
    )
    await expect(card(page, apiSource).getByTestId('source-provenance-channel')).toHaveText(
      'Channel: api',
    )
    await expect(card(page, webSource).getByTestId('source-provenance-channel')).toHaveText(
      'Channel: web',
    )
    await expect(card(page, webSource).getByTestId('source-provenance-badge')).toHaveCount(0)
    await expect(page.getByTestId('source-provenance-client')).toHaveCount(0)

    await card(page, mcpSource).getByRole('heading', { level: 2 }).getByRole('link').click()
    await expect(page).toHaveURL(/\/source\//)
    await expect(header(page).getByTestId('source-provenance-badge')).toHaveText(
      `via ${clientName}`,
    )
    await expect(header(page).getByTestId('source-provenance-channel')).toHaveText('Channel: mcp')
    await expect(header(page).getByTestId('source-provenance-client')).toContainText(
      `Client: ${clientName}`,
    )
    await expect(header(page).getByTestId('source-provenance-client-verification')).toHaveText(
      'Verified',
    )
    await expect(header(page).getByTestId('topic-provenance-badge')).toHaveCount(0)
  })

  test('source detail marks an unverified feed OAuth client', async ({ page }) => {
    await search(page)

    await expect(card(page, apiSource)).toBeVisible()
    await card(page, apiSource).getByRole('heading', { level: 2 }).getByRole('link').click()
    await expect(page).toHaveURL(/\/source\//)
    await expect(header(page).getByTestId('source-provenance-badge')).toHaveText('via API')
    await expect(header(page).getByTestId('source-provenance-channel')).toHaveText('Channel: api')
    await expect(header(page).getByTestId('source-provenance-client-verification')).toHaveText(
      'Unverified',
    )
    await expect(header(page).getByTestId('topic-provenance-channel')).toHaveCount(0)
  })
})
