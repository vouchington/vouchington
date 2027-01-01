import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page, type WithMonitoredPage } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { randomSuffix, requireTestValue, scrollToLoadMore } from '@vouchington/playwright'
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

async function openSecondPage(page: Page, ownerId: string, query: string) {
  // The directory serves 20 cards per page. Sort the target after the first 20.
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      insertTestCommunity({ createdById: ownerId, name: `${query} A${i}` }),
    ),
  )
  await navigateTo(page, '/communities')
  await page.getByTestId('list-filters-search-input').fill(query)
  await page.getByTestId('list-filters-search-submit').click()
  await expect(page).toHaveURL(url => url.searchParams.get('q') === query)
  await page.getByTestId('list-filters-sort-trigger').click()
  await page.getByTestId('list-filters-sort-option-name').click()
  await page.getByTestId('list-filters-search-submit').click()
  await expect(page).toHaveURL(url => url.searchParams.get('sort') === 'name')
  const cards = page.getByTestId('community-card')
  await expect(cards).toHaveCount(20)
  const next = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/communities' && url.searchParams.has('after')
  })
  await scrollToLoadMore(page, { sentinelTestId: 'paginated-list-continuation' })
  await next
}

async function tryStaleJoin(
  page: Page,
  withMonitoredPage: WithMonitoredPage,
  change: 'archive' | 'join',
  surface: 'detail' | 'directory' = 'detail',
) {
  const suffix = randomSuffix()
  const owner = requireTestValue(await createTestUser(), 'Expected owner')
  const visitor = requireTestValue(await createTestUser(), 'Expected visitor')
  const slug = `stale-join-${suffix}`
  const query = `Join${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    name: `${query} Z`,
    slug,
    visibility: 'public',
  })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  await loginAsUser(page, visitor.id)
  const directory = surface === 'directory'
  if (directory) await openSecondPage(page, owner.id, query)
  else await navigateTo(page, `/communities/${slug}`)
  const container = directory
    ? page.getByTestId('community-card').filter({ hasText: community.name })
    : page.getByTestId('community-header')
  const join = container.getByTestId('community-join-button')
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
  const directoryReads: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname === '/api/v1/communities') {
      directoryReads.push(url.searchParams.has('after') ? 'next' : 'first')
    }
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
  if (directory) expect(directoryReads).toStrictEqual(['first', 'next'])
  return container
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

test('a later directory card shows the archive notice after a rejected join', async ({
  page,
  withMonitoredPage,
}) => {
  const card = await tryStaleJoin(page, withMonitoredPage, 'archive', 'directory')
  await expect(card.getByText('Archivada. Esta comunidad es de solo lectura.')).toBeFocused()
})

test('a later directory card reflects membership from another session', async ({
  page,
  withMonitoredPage,
}) => {
  const card = await tryStaleJoin(page, withMonitoredPage, 'join', 'directory')
  await expect(card.getByTestId('join-button-leave')).toBeFocused()
  await expect(card.getByTestId('community-card-joined-badge')).toBeVisible()
})
