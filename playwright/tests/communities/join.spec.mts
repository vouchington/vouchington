import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS } from '../../helpers/browser-state.mts'
import {
  navigateTo,
  randomSuffix,
  requireTestValue,
  resetAnonymousBrowserStateBeforeNavigation,
} from 'vouchington-tooling/playwright'
import {
  createTestUser,
  insertTestCommunity,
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
  return { suffix, slug }
}

test.describe('Community Join/Leave', () => {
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
    await expect(page.getByRole('link', { name: `@${member.username}` })).toBeVisible()

    await page.reload()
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

    await page.reload()
    await expect(page.getByRole('link', { name: `@${member.username}` })).toBeHidden()
    await expect(page.getByTestId('community-join-button')).toBeVisible()
  })

  test('signed-in user applies to a private community and sees pending state persist', async ({
    page,
  }) => {
    const { suffix, slug: privateSlug } = await seedCommunityWithOwner({
      prefix: 'join-private',
      visibility: 'private',
    })
    const applicant = requireTestValue(
      await createTestUser({ username: `apply-applicant-${suffix}` }),
      'Failed to create applicant',
    )

    await loginAsUser(page, applicant.id)
    await navigateTo(page, `/communities/${privateSlug}`)
    await expect(page.getByTestId('join-button-apply-to-join')).toBeVisible()

    await page.getByTestId('join-button-apply-to-join').click()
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
    await expect(page.getByTestId('join-button-application-pending')).toBeVisible()
    await expect(page.getByTestId('join-button-application-pending')).toBeDisabled()
    await expect(page.getByTestId('community-feed-application-pending')).toBeVisible()

    await page.getByTestId('community-nav-apply').click()
    await expect(page).toHaveURL(`/communities/${privateSlug}/apply`)
    await expect(page.getByTestId('apply-page-pending-button')).toBeVisible()
    await expect(page.getByTestId('apply-page-pending-button')).toBeDisabled()

    await page.reload()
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
