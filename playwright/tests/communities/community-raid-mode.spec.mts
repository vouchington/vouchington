import { apiRequest } from '../../helpers/api-request.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'

let ownerUserId = ''
let communitySlug = ''
let communityId = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()
  const owner = await createTestUser({ username: `raid-mode-owner-${suffix}` })
  if (!owner) throw new Error('Failed to create owner')

  ownerUserId = owner.id
  communitySlug = `raid-mode-${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: communitySlug,
    name: `Raid Mode ${suffix}`,
    visibility: 'public',
  })
  communityId = community.id
  await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
})

test.describe('community raid mode', () => {
  test('owner activates and lifts temporary restrictions', async ({ page, withMonitoredPage }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, `/communities/${communitySlug}/settings/moderation`)

    await expect(page.getByTestId('community-raid-mode-heading')).toBeVisible()
    await expect(page.getByTestId('community-raid-mode-empty')).toBeVisible()

    await page.getByTestId('community-raid-mode-reason').pressSequentially('Playwright raid mode')

    const activateDone = page.waitForResponse(
      resp => resp.url().includes('/restrictions') && resp.request().method() === 'POST',
    )
    await page.getByTestId('community-raid-mode-activate').click()
    await activateDone

    await expect(page.getByTestId('community-raid-mode-active-row')).toHaveCount(2)
    await expect(page.getByTestId('community-raid-mode-lift-all')).toBeVisible()

    await withMonitoredPage(async other => {
      await loginAsUser(other, ownerUserId)
      await navigateTo(other, `/communities/${communitySlug}/settings/moderation`)
      await other.getByTestId('community-raid-mode-lift').first().click()
      await expect(other.getByTestId('community-raid-mode-active-row')).toHaveCount(1)
    })

    // The first restriction was lifted in the other session. Refresh on the stale DELETE.
    const liftDone = page.waitForResponse(
      resp => resp.url().includes('/restrictions/') && resp.request().method() === 'DELETE',
    )
    await page.getByTestId('community-raid-mode-lift').first().click()
    expect((await liftDone).status()).toBe(404)
    await expect(page.getByText('This restriction was already lifted or expired.')).toBeVisible()

    await expect(page.getByTestId('community-raid-mode-active-row')).toHaveCount(1)
    await page.getByRole('tab', { name: 'Past', exact: true }).click()
    await expect(page.getByRole('tab', { name: 'Past', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(page.getByTestId('community-raid-mode-lift-all')).not.toBeAttached()
    await page.getByRole('tab', { name: 'Active', exact: true }).click()
    await expect(page.getByTestId('community-raid-mode-lift-all')).toBeEnabled()
    const renamed = `renamed-${randomSuffix()}`
    await withMonitoredPage(async other => {
      await loginAsUser(other, ownerUserId)
      const response = await apiRequest(other, 'PATCH', `/api/v1/communities/${communityId}`, {
        slug: renamed,
      })
      expect(response.ok()).toBe(true)
    })
    const lifts: string[] = []
    page.on('request', request => {
      if (request.method() === 'DELETE' && request.url().includes('/restrictions/'))
        lifts.push(request.url())
    })
    await page.getByTestId('community-raid-mode-lift-all').click()
    await expect(page).toHaveURL(`/communities/${renamed}/settings/moderation`)
    await expect(page.getByTestId('community-raid-mode-empty')).toBeVisible()
    await page.getByRole('tab', { name: 'Past', exact: true }).click()
    await expect(page.getByTestId('community-raid-mode-active-row')).toHaveCount(2)
    await page.getByRole('tab', { name: 'Active', exact: true }).click()
    await expect(page.getByTestId('community-raid-mode-empty')).toBeVisible()
    expect(lifts).toHaveLength(1)
  })
})
