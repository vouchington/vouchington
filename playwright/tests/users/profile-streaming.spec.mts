import { randomSuffix } from 'vouchington-tooling/playwright'
import { updateUserFields } from '../../../backend/services/users/update-fields.mts'
import { createTestPost } from '../../../backend/test-helpers/entities/create-test-entities.mts'
import { bookmarkEntity } from '../../../backend/services/bookmarks/upsert.mts'
import { insertTestLocalFollow } from '../../../backend/test-helpers/entities/follows.mts'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Page } from '../../helpers/test.mts'

function createOwner() {
  return createTestUser({ username: `pw-profile-${randomSuffix()}` })
}

async function openProfile(page: Page, path: string) {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await navigateTo(page, path)
  await page.waitForLoadState('load')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByTestId('user-profile-tab-posts')).toBeVisible()
}

async function expectStableProfile(page: Page) {
  const shifts = await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
    if (!PerformanceObserver.supportedEntryTypes.includes('layout-shift'))
      throw new Error('Layout shift measurement is unavailable')
    const observer = new PerformanceObserver(() => {})
    observer.observe({ type: 'layout-shift', buffered: true })
    const entries = observer.takeRecords()
    observer.disconnect()
    return entries.flatMap(entry => {
      const shift = entry as PerformanceEntry & {
        hadRecentInput: boolean
        value: number
        sources: {
          node: Element | null
          previousRect: DOMRectReadOnly
          currentRect: DOMRectReadOnly
        }[]
      }
      if (shift.hadRecentInput) return []
      return [
        {
          value: shift.value,
          sources: shift.sources.map(({ node, previousRect, currentRect }) => ({
            element: node?.outerHTML?.slice(0, 120),
            from: [previousRect.x, previousRect.y, previousRect.width, previousRect.height],
            to: [currentRect.x, currentRect.y, currentRect.width, currentRect.height],
          })),
        },
      ]
    })
  })
  expect(
    shifts.reduce((total, shift) => total + shift.value, 0),
    JSON.stringify(shifts),
  ).toBeLessThan(0.01)
}

test('profile layout shift with posts', async ({ page }) => {
  await withCleanUser(page)
  const user = await createOwner()
  await createTestPost({
    user,
    title: `Profile discussion ${randomSuffix()}`,
    post_type: 'discussion',
  })
  await openProfile(page, `/user/${user.username}/posts`)
  await expect(page.getByTestId('post-card-root').first()).toBeVisible()
  await expectStableProfile(page)
})

test('profile layout shift with no posts', async ({ page }) => {
  await withCleanUser(page)
  const user = await createOwner()
  await openProfile(page, `/user/${user.username}/posts`)
  await expect(page.getByText('No posts found', { exact: true })).toBeVisible()
  await expectStableProfile(page)
})

test('profile layout shift for the owner', async ({ page }) => {
  const user = await withCleanUser(page)
  await openProfile(page, `/user/${user.username}`)
  await expect(page.getByRole('link', { name: 'About Me', exact: true })).toBeVisible()
  await expectStableProfile(page)
})

async function profileStatus(page: Page, path: string) {
  const response = await page.request.get(path, { maxRedirects: 0 })
  return response.status()
}

test('a missing profile returns HTTP 404 before posts stream', async ({ page }) => {
  await withCleanUser(page)
  expect(await profileStatus(page, `/user/pw-missing-${randomSuffix()}/posts`)).toBe(404)
})

test('a private following list returns HTTP 404', async ({ page }) => {
  await withCleanUser(page)
  const owner = await createOwner()
  await updateUserFields(owner.id, { follows_visibility: 'nobody' })
  expect(await profileStatus(page, `/user/${owner.username}/users/following`)).toBe(404)
})

test('blocking a mutual follower revokes access to the mutual-only following list', async ({
  page,
}) => {
  const viewer = await withCleanUser(page)
  const owner = await createOwner()
  await updateUserFields(owner.id, { follows_visibility: 'mutual_followers' })
  await insertTestLocalFollow(owner.id, viewer.id)
  await insertTestLocalFollow(viewer.id, owner.id)
  const path = `/user/${owner.username}/users/following`
  expect(await profileStatus(page, path)).toBe(200)
  // Blocking removes the owner's follow. Public lists remain public.
  await bookmarkEntity(owner, 'user', { id: viewer.id }, 'block')
  expect(await profileStatus(page, path)).toBe(404)
})
