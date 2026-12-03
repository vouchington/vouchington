import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestList } from '../../../backend/test-helpers/index.mts'
import { insertContentProvenanceOAuthClient } from '../../../backend/test-helpers/data-stores/psql/content-provenance.mts'
import {
  renameTestOAuthClient,
  setTestOAuthClientVerified,
} from '../../../backend/test-helpers/entities/oauth-client-management.mts'

// The shared seeded administrator that owns the AUTH_STATE session.
const STAFF_USER_ID = '019f0000-0000-7000-8000-000000000000'

type Channel = 'mcp' | 'api' | 'web'
type SeededList = { id: string; name: string }

let suffix = ''
let clientName = ''
let verifiedClientId = ''
let unverifiedClientId = ''
let staffOwnedMcpList: SeededList
let staffOwnedApiList: SeededList
let staffOwnedWebList: SeededList

async function seedList(channel: Channel, ownerUserId: string, label: string): Promise<SeededList> {
  const name = `PW Provenance ${label} ${suffix} ${channel}`
  const oauthClientId = channel === 'mcp' ? verifiedClientId : unverifiedClientId
  const list = await insertTestList({
    ownerUserId,
    name,
    visibility: 'public',
    provenance:
      channel === 'web'
        ? { createdVia: 'web', oauthClientId: null }
        : { createdVia: channel, oauthClientId },
  })
  return { id: list.id, name }
}

// A list has no browse surface: its card is the owner's row on /my/lists.
const row = (page: Page, { name }: SeededList) =>
  page.getByTestId('my-list-row').filter({ hasText: name })

const header = (page: Page) => page.getByTestId('list-header')

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  suffix = randomSuffix()
  clientName = `Provenance Agent ${suffix}`
  verifiedClientId = await insertContentProvenanceOAuthClient()
  await renameTestOAuthClient(verifiedClientId, clientName)
  await setTestOAuthClientVerified(verifiedClientId, STAFF_USER_ID)
  unverifiedClientId = await insertContentProvenanceOAuthClient()
  staffOwnedMcpList = await seedList('mcp', STAFF_USER_ID, 'staff')
  staffOwnedApiList = await seedList('api', STAFF_USER_ID, 'staff')
  staffOwnedWebList = await seedList('web', STAFF_USER_ID, 'staff')
})

test.describe('List provenance — public viewers', () => {
  test('my lists rows and list detail show public provenance without staff fields', async ({
    page,
  }) => {
    const owner = await withCleanUser(page)
    const ownMcpList = await seedList('mcp', owner.id, 'own')
    const ownApiList = await seedList('api', owner.id, 'own')
    const ownWebList = await seedList('web', owner.id, 'own')

    await navigateTo(page, '/my/lists')

    await expect(row(page, ownMcpList).getByTestId('list-provenance-badge')).toHaveText(
      `via ${clientName}`,
    )
    await expect(row(page, ownApiList).getByTestId('list-provenance-badge')).toHaveText('via API')
    await expect(row(page, ownWebList)).toBeVisible()
    await expect(row(page, ownWebList).getByTestId('list-provenance-badge')).toHaveCount(0)
    await expect(page.getByTestId('list-provenance-channel')).toHaveCount(0)

    await row(page, ownApiList).getByTestId('my-list-item').click()
    await expect(page).toHaveURL(new RegExp(`/list/${ownApiList.id}$`))
    await expect(header(page).getByTestId('list-provenance-badge')).toHaveText('via API')
    await expect(header(page).getByTestId('list-provenance-channel')).toHaveCount(0)
    await expect(header(page).getByTestId('list-provenance-client')).toHaveCount(0)
    await expect(header(page).getByTestId('list-provenance-client-verification')).toHaveCount(0)

    await page.getByTestId('sidebar-nav-my-lists').first().click()
    await expect(page).toHaveURL(/\/my\/lists$/)

    await row(page, ownWebList).getByTestId('my-list-item').click()
    await expect(page).toHaveURL(new RegExp(`/list/${ownWebList.id}$`))
    await expect(page.getByTestId('list-name')).toHaveText(ownWebList.name)
    await expect(header(page).getByTestId('list-provenance-badge')).toHaveCount(0)
  })
})

test.describe('List provenance — staff viewers', () => {
  test.use({ storageState: AUTH_STATE })

  test('my lists rows and list detail show raw channel and client verification for staff', async ({
    page,
  }) => {
    await navigateTo(page, '/my/lists')

    await expect(row(page, staffOwnedMcpList).getByTestId('list-provenance-channel')).toHaveText(
      'Channel: mcp',
    )
    await expect(row(page, staffOwnedApiList).getByTestId('list-provenance-channel')).toHaveText(
      'Channel: api',
    )
    await expect(row(page, staffOwnedWebList).getByTestId('list-provenance-channel')).toHaveText(
      'Channel: web',
    )
    await expect(row(page, staffOwnedWebList).getByTestId('list-provenance-badge')).toHaveCount(0)
    await expect(page.getByTestId('list-provenance-client')).toHaveCount(0)

    await row(page, staffOwnedMcpList).getByTestId('my-list-item').click()
    await expect(page).toHaveURL(new RegExp(`/list/${staffOwnedMcpList.id}$`))
    await expect(header(page).getByTestId('list-provenance-badge')).toHaveText(`via ${clientName}`)
    await expect(header(page).getByTestId('list-provenance-channel')).toHaveText('Channel: mcp')
    await expect(header(page).getByTestId('list-provenance-client')).toContainText(
      `Client: ${clientName}`,
    )
    await expect(header(page).getByTestId('list-provenance-client-verification')).toHaveText(
      'Verified',
    )

    await page.getByTestId('sidebar-nav-my-lists').first().click()
    await expect(page).toHaveURL(/\/my\/lists$/)

    await row(page, staffOwnedApiList).getByTestId('my-list-item').click()
    await expect(page).toHaveURL(new RegExp(`/list/${staffOwnedApiList.id}$`))
    await expect(header(page).getByTestId('list-provenance-badge')).toHaveText('via API')
    await expect(header(page).getByTestId('list-provenance-client-verification')).toHaveText(
      'Unverified',
    )
  })
})
