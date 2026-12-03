import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect, type Page, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { createTestUser, insertTestCommunity } from '../../../backend/test-helpers/index.mts'
import { insertContentProvenanceOAuthClient } from '../../../backend/test-helpers/data-stores/psql/content-provenance.mts'
import {
  renameTestOAuthClient,
  setTestOAuthClientVerified,
} from '../../../backend/test-helpers/entities/oauth-client-management.mts'

// The shared seeded administrator that owns the AUTH_STATE session.
const STAFF_USER_ID = '019f0000-0000-7000-8000-000000000000'

type SeededCommunity = { slug: string; name: string }

let suffix = ''
let clientName = ''
let mcpCommunity: SeededCommunity
let apiCommunity: SeededCommunity
let webCommunity: SeededCommunity

async function seedCommunity(
  channel: 'mcp' | 'api' | 'web',
  createdById: string,
  oauthClientId: string | null,
): Promise<SeededCommunity> {
  const slug = `pw-provenance-${channel}-${suffix}`
  const name = `PW Provenance ${suffix} ${channel}`
  await insertTestCommunity({
    name,
    slug,
    createdById,
    provenance:
      channel === 'web'
        ? { createdVia: 'web', oauthClientId: null }
        : { createdVia: channel, oauthClientId },
  })
  return { slug, name }
}

const card = (page: Page, { slug }: SeededCommunity) =>
  page
    .getByTestId('community-card')
    .filter({ has: page.getByTestId(`community-card-link-${slug}`) })

const header = (page: Page) => page.getByTestId('community-header')

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  // Fresh per entry: community slugs, names and users.username are globally unique.
  suffix = randomSuffix()
  clientName = `Provenance Agent ${suffix}`
  const author = await createTestUser({ username: `pw-provenance-${suffix}` })
  const verifiedClientId = await insertContentProvenanceOAuthClient()
  await renameTestOAuthClient(verifiedClientId, clientName)
  await setTestOAuthClientVerified(verifiedClientId, STAFF_USER_ID)
  const unverifiedClientId = await insertContentProvenanceOAuthClient()
  mcpCommunity = await seedCommunity('mcp', author.id, verifiedClientId)
  apiCommunity = await seedCommunity('api', author.id, unverifiedClientId)
  webCommunity = await seedCommunity('web', author.id, null)
})

test.describe('Community provenance — public viewers', () => {
  test('public viewers see API/MCP badges on search cards and detail headers while web communities and staff provenance stay hidden', async ({
    page,
  }) => {
    const query = `PW Provenance ${suffix}`
    await navigateTo(page, '/communities')
    await expect(page.getByTestId('communities-page-heading')).toBeVisible()
    await waitForBelowFoldHydration(page)

    const main = page.getByRole('main')
    await main.getByRole('combobox', { name: 'Search communities by text or topic' }).fill(query)
    await main.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page).toHaveURL(
      url => url.pathname === '/communities' && url.searchParams.get('q') === query,
    )

    await expect(card(page, mcpCommunity).getByTestId('community-provenance-badge')).toHaveText(
      `via ${clientName}`,
    )
    await expect(card(page, apiCommunity).getByTestId('community-provenance-badge')).toHaveText(
      'via API',
    )
    await expect(card(page, webCommunity)).toBeVisible()
    await expect(card(page, webCommunity).getByTestId('community-provenance-badge')).toHaveCount(0)
    await expect(page.getByTestId('community-provenance-channel')).toHaveCount(0)

    await card(page, apiCommunity).getByRole('link', { name: apiCommunity.name }).click()
    await expect(page).toHaveURL(`/communities/${apiCommunity.slug}`)

    await expect(header(page).getByTestId('community-provenance-badge')).toHaveText('via API')
    await expect(header(page).getByTestId('community-provenance-channel')).toHaveCount(0)
    await expect(header(page).getByTestId('community-provenance-client')).toHaveCount(0)
    await expect(header(page).getByTestId('community-provenance-client-verification')).toHaveCount(
      0,
    )

    await page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: 'Communities' })
      .click()
    await expect(page).toHaveURL('/communities')
    await waitForBelowFoldHydration(page)

    await main.getByRole('combobox', { name: 'Search communities by text or topic' }).fill(query)
    await main.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page).toHaveURL(
      url => url.pathname === '/communities' && url.searchParams.get('q') === query,
    )

    await card(page, webCommunity).getByRole('link', { name: webCommunity.name }).click()
    await expect(page).toHaveURL(`/communities/${webCommunity.slug}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(webCommunity.name)
    await expect(header(page).getByTestId('community-provenance-badge')).toHaveCount(0)
  })
})

test.describe('Community provenance — staff viewers', () => {
  test.use({ storageState: AUTH_STATE })

  test('staff viewers see raw channels on cards and OAuth client + verification state on community detail', async ({
    page,
  }) => {
    const query = `PW Provenance ${suffix}`
    await navigateTo(page, '/communities')
    await expect(page.getByTestId('communities-page-heading')).toBeVisible()
    await waitForBelowFoldHydration(page)

    const main = page.getByRole('main')
    await main.getByRole('combobox', { name: 'Search communities by text or topic' }).fill(query)
    await main.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page).toHaveURL(
      url => url.pathname === '/communities' && url.searchParams.get('q') === query,
    )

    await expect(card(page, mcpCommunity).getByTestId('community-provenance-channel')).toHaveText(
      'Channel: mcp',
    )
    await expect(card(page, apiCommunity).getByTestId('community-provenance-channel')).toHaveText(
      'Channel: api',
    )
    await expect(card(page, webCommunity).getByTestId('community-provenance-channel')).toHaveText(
      'Channel: web',
    )
    await expect(card(page, webCommunity).getByTestId('community-provenance-badge')).toHaveCount(0)
    await expect(page.getByTestId('community-provenance-client')).toHaveCount(0)

    await card(page, mcpCommunity).getByRole('link', { name: mcpCommunity.name }).click()
    await expect(page).toHaveURL(`/communities/${mcpCommunity.slug}`)

    await expect(header(page).getByTestId('community-provenance-badge')).toHaveText(
      `via ${clientName}`,
    )
    await expect(header(page).getByTestId('community-provenance-channel')).toHaveText(
      'Channel: mcp',
    )
    await expect(header(page).getByTestId('community-provenance-client')).toContainText(
      `Client: ${clientName}`,
    )
    await expect(header(page).getByTestId('community-provenance-client-verification')).toHaveText(
      'Verified',
    )

    await page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: 'Communities' })
      .click()
    await expect(page).toHaveURL('/communities')
    await waitForBelowFoldHydration(page)

    await main.getByRole('combobox', { name: 'Search communities by text or topic' }).fill(query)
    await main.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page).toHaveURL(
      url => url.pathname === '/communities' && url.searchParams.get('q') === query,
    )

    await card(page, apiCommunity).getByRole('link', { name: apiCommunity.name }).click()
    await expect(page).toHaveURL(`/communities/${apiCommunity.slug}`)

    await expect(header(page).getByTestId('community-provenance-badge')).toHaveText('via API')
    await expect(header(page).getByTestId('community-provenance-client-verification')).toHaveText(
      'Unverified',
    )
  })
})
