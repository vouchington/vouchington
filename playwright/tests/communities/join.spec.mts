import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS } from '../../helpers/browser-state.mts'
import {
  randomSuffix,
  requireTestValue,
  resetAnonymousBrowserStateBeforeNavigation,
} from '@vouchington/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityApplication,
  insertTestCommunityBan,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'

/**
 * Community join, leave, and application flow tests.
 */

async function seedCommunityWithOwner(options: {
  prefix: string
  visibility: 'public' | 'private'
}) {
  const suffix = randomSuffix()
  const owner = requireTestValue(
    await createTestUser({ username: `${options.prefix}-owner-${suffix}` }),
    'Failed to create owner',
  )
  const slug = `pw-${options.prefix}-${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    name: `PW ${options.prefix} ${suffix}`,
    slug,
    visibility: options.visibility,
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: owner.id,
    role: 'owner',
  })
  return { suffix, slug, communityId: community.id, owner }
}

test.describe('Community Join/Leave', () => {
  test('ban details stay accessible when a community is archived and restored', async ({
    page,
    withMonitoredPage,
  }) => {
    const { suffix, slug, communityId, owner } = await seedCommunityWithOwner({
      prefix: 'ban-archive',
      visibility: 'public',
    })
    const viewer = requireTestValue(
      await createTestUser({ username: `banned-${suffix}` }),
      'Failed to create banned viewer',
    )
    await insertTestCommunityBan({
      communityId,
      userId: viewer.id,
      bannedById: owner.id,
      reason: 'Repeated spam',
    })
    await loginAsUser(page, viewer.id)
    await withMonitoredPage(async ownerPage => {
      await loginAsUser(ownerPage, owner.id)
      const path = `/api/v1/communities/${slug}`
      const header = page.getByTestId('community-header')
      const notice = header.getByText('Archived. This community is read-only.')
      const ban = header.getByRole('link', { name: 'View your ban' })
      const archived = await apiRequest(ownerPage, 'PATCH', path, { archive: true })
      expect(archived.ok()).toBe(true)
      await navigateTo(page, `/communities/${slug}`)
      await expect(notice).toBeVisible()
      await expect(ban).toBeVisible()
      await expect(ban).toHaveAttribute('href', '/my/bans')
      await expect(header.getByTestId('community-join-button')).toHaveCount(0)

      const restored = await apiRequest(ownerPage, 'PATCH', path, { archive: false })
      expect(restored.ok()).toBe(true)
      await reloadPage(page)
      await expect(ban).toBeVisible()
      await expect(notice).toHaveCount(0)
      await expect(header.getByTestId('community-join-button')).toHaveCount(0)
      await ban.click()
      await expect(page.getByTestId('my-ban-item')).toBeVisible()
    })
  })

  test('an archived community offers signed-out visitors neither Join nor ban details', async ({
    page,
    withMonitoredPage,
  }) => {
    const { slug, owner } = await seedCommunityWithOwner({
      prefix: 'archive-anon',
      visibility: 'public',
    })
    await withMonitoredPage(async ownerPage => {
      await loginAsUser(ownerPage, owner.id)
      const archived = await apiRequest(ownerPage, 'PATCH', `/api/v1/communities/${slug}`, {
        archive: true,
      })
      expect(archived.ok()).toBe(true)
    })
    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await navigateTo(page, `/communities/${slug}`)
    const header = page.getByTestId('community-header')
    await expect(header.getByText('Archived. This community is read-only.')).toBeVisible()
    await expect(header.getByTestId('join-button-signed-out')).toHaveCount(0)
    await expect(header.getByTestId('join-button-banned')).toHaveCount(0)
  })

  test('an existing member can leave only after the owner restores an archived community', async ({
    page,
    withMonitoredPage,
  }) => {
    const { suffix, slug, communityId, owner } = await seedCommunityWithOwner({
      prefix: 'archive',
      visibility: 'public',
    })
    const member = requireTestValue(
      await createTestUser({ username: `archive-member-${suffix}` }),
      'Failed to create member',
    )
    await insertTestCommunityMember({ communityId, userId: member.id, role: 'member' })
    await loginAsUser(page, member.id)
    await withMonitoredPage(async ownerPage => {
      await loginAsUser(ownerPage, owner.id)
      const path = `/api/v1/communities/${slug}`
      const archived = await apiRequest(ownerPage, 'PATCH', path, { archive: true })
      expect(archived.ok()).toBe(true)
      await navigateTo(page, `/communities/${slug}`)
      const status = page
        .getByTestId('community-header')
        .getByText('Archived. This community is read-only.')
      await expect(status).toBeVisible()
      await expect(page.getByTestId('join-button-leave')).toHaveCount(0)
      const restored = await apiRequest(ownerPage, 'PATCH', path, { archive: false })
      expect(restored.ok()).toBe(true)
      await reloadPage(page)
      await expect(status).toHaveCount(0)
      await page.getByTestId('join-button-leave').click()
      await expect(page.getByTestId('community-join-button')).toBeVisible()
      await reloadPage(page)
      await expect(page.getByTestId('community-join-button')).toBeVisible()
    })
  })

  test('signed-in user joins an open community, sees themselves in members, persists across reload, and leaves', async ({
    page,
  }) => {
    const { suffix, slug: publicSlug } = await seedCommunityWithOwner({
      prefix: 'join-public',
      visibility: 'public',
    })
    const member = requireTestValue(
      await createTestUser({ username: `join-member-${suffix}` }),
      'Failed to create member',
    )

    await loginAsUser(page, member.id)
    await navigateTo(page, `/communities/${publicSlug}`)

    await expect(page.getByTestId('community-join-button')).toBeVisible()
    await expect(page.getByTestId('community-header-metrics')).toContainText('1 member')

    const joinResponse = page.waitForResponse(
      response =>
        response.url().includes(`/api/v1/communities/${publicSlug}/members`) &&
        response.request().method() === 'POST',
    )
    await page.getByTestId('community-join-button').click()
    expect((await joinResponse).ok()).toBe(true)

    await expect(page.getByTestId('join-button-leave')).toBeVisible()
    await expect(page.getByTestId('community-header-metrics')).toContainText('2 members')

    await page.getByTestId('community-nav-members').click()
    await expect(page).toHaveURL(`/communities/${publicSlug}/members`)
    await waitForBelowFoldHydration(page)
    await expect(page.getByRole('link', { name: `@${member.username}` })).toBeVisible()

    await reloadPage(page)
    await waitForBelowFoldHydration(page)
    await expect(page.getByRole('link', { name: `@${member.username}` })).toBeVisible()
    await expect(page.getByTestId('join-button-leave')).toBeVisible()

    const leaveResponse = page.waitForResponse(
      response =>
        response.url().includes(`/api/v1/communities/${publicSlug}/members`) &&
        response.request().method() === 'DELETE',
    )
    await page.getByTestId('join-button-leave').click()
    expect((await leaveResponse).ok()).toBe(true)
    await expect(page.getByTestId('community-join-button')).toBeVisible()

    await reloadPage(page)
    await waitForBelowFoldHydration(page)
    await expect(page.getByRole('link', { name: `@${member.username}` })).toBeHidden()
    await expect(page.getByTestId('community-join-button')).toBeVisible()
  })

  test('signed-in non-member applies to a private community and owner sees the application', async ({
    page,
    withMonitoredPage,
  }) => {
    const {
      suffix,
      slug: privateSlug,
      owner,
    } = await seedCommunityWithOwner({
      prefix: 'join-private',
      visibility: 'private',
    })
    const applicant = requireTestValue(
      await createTestUser({ username: `apply-${suffix}` }),
      'Failed to create applicant',
    )

    await loginAsUser(page, applicant.id)
    await navigateTo(page, `/communities/${privateSlug}`)

    await expect(page).toHaveURL(`/communities/${privateSlug}/apply`)

    await page.getByRole('textbox').pressSequentially('Excited to join and contribute.')
    const applyResponse = page.waitForResponse(
      response =>
        response.url().includes(`/api/v1/communities/${privateSlug}/applications`) &&
        response.request().method() === 'POST',
    )
    await page.getByTestId('application-form-apply-to-join').click()
    expect((await applyResponse).ok()).toBe(true)
    await expect(page).toHaveURL(`/communities/${privateSlug}`)

    await withMonitoredPage(async ownerPage => {
      await loginAsUser(ownerPage, owner.id)
      await navigateTo(ownerPage, `/communities/${privateSlug}/settings/applications`)
      await expect(ownerPage.getByTestId('community-applications-heading')).toBeVisible()
      await expect(ownerPage.getByText('Excited to join and contribute.')).toBeVisible()
    })
  })

  test('pending applicant sees disabled pending controls across detail and apply pages', async ({
    page,
  }) => {
    const {
      suffix,
      slug: privateSlug,
      communityId,
    } = await seedCommunityWithOwner({
      prefix: 'join-pending',
      visibility: 'private',
    })
    const applicant = requireTestValue(
      await createTestUser({ username: `apply-pending-${suffix}` }),
      'Failed to create pending applicant',
    )
    await insertTestCommunityApplication({
      communityId,
      userId: applicant.id,
      message: 'Pending application message.',
    })

    await loginAsUser(page, applicant.id)
    await navigateTo(page, `/communities/${privateSlug}`)

    await expect(page.getByTestId('join-button-application-pending')).toBeVisible()
    await expect(page.getByTestId('join-button-application-pending')).toBeDisabled()
    await expect(page.getByTestId('community-feed-application-pending')).toBeVisible()

    await page.getByTestId('community-nav-apply').click()
    await expect(page).toHaveURL(`/communities/${privateSlug}/apply`)
    await expect(page.getByTestId('apply-page-pending-button')).toBeVisible()
    await expect(page.getByTestId('apply-page-pending-button')).toBeDisabled()

    await reloadPage(page)
    await expect(page.getByTestId('apply-page-pending-button')).toBeVisible()
    await expect(page.getByTestId('apply-page-pending-button')).toBeDisabled()
  })

  test('signed-out visitor clicks Join CTA and reaches login with next param', async ({ page }) => {
    const { slug: publicSlug } = await seedCommunityWithOwner({
      prefix: 'join-anon',
      visibility: 'public',
    })

    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await navigateTo(page, `/communities/${publicSlug}`)

    await expect(page.getByTestId('join-button-signed-out')).toBeVisible()

    await page.getByTestId('join-button-signed-out').click()
    await expect(page).toHaveURL(new RegExp(`/login\\?next=.*${publicSlug}`))
  })
})
