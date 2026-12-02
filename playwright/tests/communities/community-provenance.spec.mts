import { test, expect, type Page, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { searchCommunities } from '../../helpers/search-communities.mts'
import { navigateTo, randomSuffix } from 'vouchington-tooling/playwright'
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

const submitSearch = (page: Page) => searchCommunities(page, `PW Provenance ${suffix}`)

async function search(page: Page) {
  await navigateTo(page, '/communities')
  await submitSearch(page)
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
  test('cards label API and MCP communities and leave web communities unlabeled', async ({
    page,
  }) => {
    await search(page)

    await expect(card(page, mcpCommunity).getByTestId('community-provenance-badge')).toHaveText(
      `via ${clientName}`,
    )
    await expect(card(page, apiCommunity).getByTestId('community-provenance-badge')).toHaveText(
      'via API',
    )
    await expect(card(page, webCommunity)).toBeVisible()
    await expect(card(page, webCommunity).getByTestId('community-provenance-badge')).toHaveCount(0)
  })

  test('cards show no staff-only provenance', async ({ page }) => {
    await search(page)

    await expect(card(page, apiCommunity)).toBeVisible()
    await expect(page.getByTestId('community-provenance-channel')).toHaveCount(0)
  })

  test('community detail shows the label and no staff-only provenance', async ({ page }) => {
    await navigateTo(page, `/communities/${apiCommunity.slug}`)

    await expect(header(page).getByTestId('community-provenance-badge')).toHaveText('via API')
    await expect(header(page).getByTestId('community-provenance-channel')).toHaveCount(0)
    await expect(header(page).getByTestId('community-provenance-client')).toHaveCount(0)
    await expect(header(page).getByTestId('community-provenance-client-verification')).toHaveCount(
      0,
    )
  })

  test('community detail for a web community has no provenance badge', async ({ page }) => {
    await navigateTo(page, `/communities/${webCommunity.slug}`)

    await expect(page.getByRole('heading', { level: 1 })).toContainText(webCommunity.name)
    await expect(header(page).getByTestId('community-provenance-badge')).toHaveCount(0)
  })
})

test.describe('Community provenance — staff viewers', () => {
  test.use({ storageState: AUTH_STATE })

  test('cards show the raw channel of every community but not the client', async ({ page }) => {
    await search(page)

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
  })

  test('community detail names the OAuth client and whether staff verified it', async ({
    page,
  }) => {
    await navigateTo(page, `/communities/${mcpCommunity.slug}`)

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
    await submitSearch(page)

    const apiSlug = apiCommunity.slug
    await card(page, apiCommunity).getByRole('link', { name: apiCommunity.name }).click()
    await expect(page).toHaveURL(`/communities/${apiSlug}`)

    await expect(header(page).getByTestId('community-provenance-badge')).toHaveText('via API')
    await expect(header(page).getByTestId('community-provenance-client-verification')).toHaveText(
      'Unverified',
    )
  })
})
