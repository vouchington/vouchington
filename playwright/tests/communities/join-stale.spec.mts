import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page, type WithMonitoredPage } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'

test.use({
  locale: 'es',
  allowErrorToasts:
    'A second browser changes the community before Join, so the old tab shows a localized rejection.',
})

async function tryStaleJoin(
  page: Page,
  withMonitoredPage: WithMonitoredPage,
  change: 'archive' | 'join',
) {
  const suffix = randomSuffix()
  const owner = requireTestValue(await createTestUser(), 'Expected owner')
  const visitor = requireTestValue(await createTestUser(), 'Expected visitor')
  const slug = `stale-join-${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    name: `Join ${suffix}`,
    slug,
    visibility: 'public',
  })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  await loginAsUser(page, visitor.id)
  await navigateTo(page, `/communities/${slug}`)
  const join = page.getByTestId('community-join-button')
  await expect(join).toBeVisible()
  const path = `/api/v1/communities/${slug}`
  const archived = change === 'archive'
  await withMonitoredPage(async other => {
    await loginAsUser(other, archived ? owner.id : visitor.id)
    const result = archived
      ? await apiRequest(other, 'PATCH', path, { archive: true })
      : await apiRequest(other, 'POST', `${path}/members`, {})
    expect(result.ok()).toBe(true)
  })
  const response = page.waitForResponse(
    r => r.request().method() === 'POST' && new URL(r.url()).pathname === `${path}/members`,
  )
  await join.press('Enter')
  expect((await response).status()).toBe(archived ? 403 : 409)
  await expect(page.locator('[data-sonner-toast]').first()).toContainText(
    'No puedes unirte desde esta página.',
  )
  await expect(join).toBeHidden()
}

test('a stale join shows the archive notice after the owner archives the community', async ({
  page,
  withMonitoredPage,
}) => {
  await tryStaleJoin(page, withMonitoredPage, 'archive')
  await expect(
    page
      .getByTestId('community-header')
      .getByText('Archivada. Esta comunidad es de solo lectura.', { exact: true }),
  ).toBeFocused()
})

test('a stale join offers Leave after the visitor joins in another session', async ({
  page,
  withMonitoredPage,
}) => {
  await tryStaleJoin(page, withMonitoredPage, 'join')
  await expect(page.getByTestId('join-button-leave')).toBeVisible()
})
