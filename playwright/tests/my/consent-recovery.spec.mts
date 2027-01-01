import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import {
  createTestUser,
  createTestUserWithAge,
  insertTestLocalFollow,
  createTestPost,
} from '../../../backend/test-helpers/index.mts'
import {
  deleteOwnedHouseholdsForTestUser,
  insertTestHousehold,
  insertTestHouseholdMembership,
} from '../../../backend/test-helpers/entities/households.mts'
import { updateUserFields } from '../../../backend/services/users/update-fields.mts'
import { randomSuffix } from '@vouchington/playwright'
import { loseNextReply } from '../../helpers/lose-next-reply.mts'

test.use({
  allowErrorToasts: 'The server commits before a simulated gateway timeout.',
  expectedServerErrors: [
    {
      pattern: /\/financial-access$|\/bookmarks\/user\/[^/]+$|\/block$|\/api\/v1\/users\//,
      reason: 'Dropped write responses',
    },
  ],
})

test('a member can remove financial access after losing the grant response', async ({
  page,
  withMonitoredPage,
}) => {
  const owner = await createTestUserWithAge(30 * 86400000)
  const member = await createTestUserWithAge(30 * 86400000)
  await deleteOwnedHouseholdsForTestUser(owner.id)
  const household = await insertTestHousehold(owner.id)
  await insertTestHouseholdMembership({
    householdId: household.id,
    individualId: member.individual_id!,
  })
  await loginAsUser(page, member.id)
  await navigateTo(page, '/my/household')
  const button = page.getByTestId('household-financial-access-toggle')
  await expect(button).toHaveText('Allow access')
  const url = '**/api/v1/households/*/financial-access'
  await loseNextReply(page, 'PUT', url)
  await button.click()
  await expect(button).toHaveText('Remove access')
  await expect(page.getByTestId('household-financial-access-status')).toContainText(
    'couldn’t confirm',
  )
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    await navigateTo(other, '/my/household')
    const status = other.getByTestId('household-member-financial-access-status')
    await expect(status).toContainText('Allows you to see and change')
    await button.click()
    await expect(button).toHaveText('Allow access')
    await reloadPage(other)
    await expect(status).toContainText('Has not allowed')
  })
})

test('a lost visibility reply still lets the owner hide following', async ({
  page,
  withMonitoredPage,
}) => {
  const owner = await withCleanUser(page),
    target = await createTestUser()
  await insertTestLocalFollow(owner.id, target.id)
  await updateUserFields(owner.id, { follows_visibility: 'nobody' })
  await navigateTo(page, '/my/privacy')
  const field = page.getByTestId('follows-visibility-select')
  await expect(field).toContainText('Nobody')
  const url = `**/api/v1/users/${owner.id}`
  await loseNextReply(page, 'PATCH', url)
  const refresh = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await page.route(
    '**/my/privacy?*',
    async route => {
      refresh.resolve()
      await release.promise
      await route.continue()
    },
    { times: 1 },
  )
  const failed = page.waitForResponse(url)
  await field.click()
  await page.getByTestId('follows-visibility-option-everyone').click()
  try {
    expect((await failed).status()).toBe(504)
    await refresh.promise
    await expect(field).toBeDisabled()
  } finally {
    release.resolve()
  }
  await expect(field).toBeEnabled()
  await expect(field).toContainText('Everyone')
  await withMonitoredPage(async other => {
    await withCleanUser(other)
    const path = `/user/${owner.username}/users/following`
    await navigateTo(other, path)
    await expect(
      other.getByTestId('user-list-item').filter({ hasText: target.username! }),
    ).toBeVisible()
    const hidden = page.waitForResponse(url)
    await field.click()
    await page.getByTestId('follows-visibility-option-nobody').click()
    expect((await hidden).ok()).toBe(true)
    expect((await other.request.get(path)).status()).toBe(404)
  })
})

test('a committed block hides posts and clears Following even after a timeout', async ({
  page,
  withMonitoredPage,
}) => {
  const me = await withCleanUser(page),
    target = await createTestUser()
  const title = `Note ${randomSuffix()}`
  await createTestPost({ user: target, title, post_type: 'discussion' })
  await insertTestLocalFollow(me.id, target.id)
  await navigateTo(page, `/user/${target.username}/posts`)
  const block = page.getByTestId('user-block-button').first()
  const post = page.getByTestId('post-card-root').filter({ hasText: title })
  const follow = page.getByTestId('user-profile-header').getByTestId('follow-button')
  await expect(post).toBeVisible()
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  const url = '**/api/v1/bookmarks/user/*/block'
  await loseNextReply(page, 'PUT', url)
  const readUrl = `**/api/v1/bookmarks/user/${target.id}`
  await page.route(
    readUrl,
    route => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }),
    { times: 1 },
  )
  const dropped = page.waitForResponse(url)
  await block.press('Enter')
  expect((await dropped).status()).toBe(504)
  const check = page.getByTestId('user-block-retry-button')
  await expect(check).toHaveText('Block status unknown. Check again')
  await expect(check).toBeFocused()
  await expect(check).not.toHaveAttribute('aria-pressed')
  const retry = page.waitForResponse(readUrl)
  await check.press('Enter')
  expect((await retry).request().method()).toBe('GET')
  await expect(block).toBeFocused()
  await expect(block).toHaveAttribute('aria-pressed', 'true')
  await expect(post).toHaveCount(0)
  await expect(follow).toHaveAttribute('aria-pressed', 'false')
  await withMonitoredPage(async other => {
    await loginAsUser(other, me.id)
    await navigateTo(other, '/my/users/blocked')
    await expect(
      other.getByTestId('user-list-item').filter({ hasText: target.username! }),
    ).toBeVisible()
  })
})
