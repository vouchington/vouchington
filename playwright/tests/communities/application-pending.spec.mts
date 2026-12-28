import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityApplication,
} from '../../../backend/test-helpers/index.mts'

async function seedPrivateCommunityWithApplication(options: { prefix: string; message: string }) {
  const suffix = randomSuffix()
  const owner = requireTestValue(
    await createTestUser({ username: `${options.prefix}-owner-${suffix}` }),
    'Failed to create owner',
  )
  const applicant = requireTestValue(
    await createTestUser({ username: `${options.prefix}-applicant-${suffix}` }),
    'Failed to create applicant',
  )
  const slug = `pw-${options.prefix}-${suffix}`
  const communityName = `PW ${options.prefix} ${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug,
    name: communityName,
    visibility: 'private',
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: owner.id,
    role: 'owner',
  })
  await insertTestCommunityApplication({
    communityId: community.id,
    userId: applicant.id,
    message: options.message,
  })
  return { owner, applicant, communityId: community.id, slug, communityName }
}

test.describe('Community Application Review', () => {
  test('owner reviews details and approves a pending application; applicant sees joined state', async ({
    page,
    withMonitoredPage,
  }) => {
    const { owner, applicant, slug, communityName } = await seedPrivateCommunityWithApplication({
      prefix: 'apply-approve',
      message: 'Looking forward to participating.',
    })

    await loginAsUser(page, owner.id)
    await navigateTo(page, `/communities/${slug}/settings/applications`)
    await expect(page.getByTestId('community-applications-heading')).toBeVisible()

    await page.getByTestId('application-review-view-details').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    const approveResponse = page.waitForResponse(
      response =>
        response.url().includes(`/api/v1/communities/${slug}/applications/`) &&
        response.request().method() === 'PATCH',
    )
    await page.getByTestId('application-review-approve').click()
    expect((await approveResponse).ok()).toBe(true)
    await expect(page.getByText('Approved', { exact: true })).toBeVisible()

    await withMonitoredPage(async applicantPage => {
      await loginAsUser(applicantPage, applicant.id)
      await navigateTo(applicantPage, '/communities')
      const main = applicantPage.getByRole('main')
      const searchInput = main.getByRole('combobox', {
        name: 'Search communities by text or topic',
      })
      await expect(searchInput).toBeVisible()
      await waitForBelowFoldHydration(applicantPage)

      await searchInput.fill(communityName)
      await main.getByRole('button', { name: 'Search', exact: true }).click()
      await expect(applicantPage).toHaveURL(
        url => url.pathname === '/communities' && url.searchParams.get('q') === communityName,
      )

      const communityCard = applicantPage
        .getByTestId('community-card')
        .filter({ has: applicantPage.getByTestId(`community-card-link-${slug}`) })
      await expect(communityCard.getByTestId('community-card-joined-badge')).toBeVisible()

      await applicantPage.getByTestId(`community-card-link-${slug}`).click()
      await expect(applicantPage).toHaveURL(`/communities/${slug}`)
      await expect(applicantPage.getByTestId('join-button-leave')).toBeVisible()

      await applicantPage.getByTestId('community-nav-members').click()
      await expect(applicantPage).toHaveURL(`/communities/${slug}/members`)
      await expect(
        applicantPage.getByRole('link', { name: `@${applicant.username}` }),
      ).toBeVisible()
    })
  })

  test('owner rejects a pending application with a reason and rejection persists across reload', async ({
    page,
  }) => {
    const { owner, slug } = await seedPrivateCommunityWithApplication({
      prefix: 'apply-reject',
      message: 'Please let me join.',
    })

    await loginAsUser(page, owner.id)
    await navigateTo(page, `/communities/${slug}/settings/applications`)
    await expect(page.getByTestId('community-applications-heading')).toBeVisible()

    await page.getByTestId('application-review-reject').click()
    await page.getByRole('textbox').pressSequentially('Community is currently full.')

    const rejectResponse = page.waitForResponse(
      response =>
        response.url().includes(`/api/v1/communities/${slug}/applications/`) &&
        response.request().method() === 'PATCH',
    )
    await page.getByTestId('application-review-confirm-reject').click()
    expect((await rejectResponse).ok()).toBe(true)
    await expect(page.getByText('Rejected', { exact: true })).toBeVisible()

    await reloadPage(page)
    await expect(page.getByText('Rejected', { exact: true })).toBeVisible()
  })

  test('a slow rejection keeps the reason typed for the next applicant', async ({ page }) => {
    const { owner, communityId, slug } = await seedPrivateCommunityWithApplication({
      prefix: 'apply-slow',
      message: 'First applicant',
    })
    const nextApplicant = requireTestValue(await createTestUser(), 'Failed to create applicant')
    await insertTestCommunityApplication({
      communityId,
      userId: nextApplicant.id,
      message: 'Next applicant',
    })
    await loginAsUser(page, owner.id)
    await navigateTo(page, `/communities/${slug}/settings/applications`)

    const cards = page.locator('[data-focus-row]')
    const first = cards.filter({ hasText: 'First applicant' })
    const next = cards.filter({ hasText: 'Next applicant' })
    const endpoint = `**/api/v1/communities/${slug}/applications/*`
    const release = Promise.withResolvers<void>()
    await page.route(
      endpoint,
      async route => {
        await release.promise
        await route.continue()
      },
      { times: 1 },
    )
    const rejecting = page.waitForRequest(endpoint)
    const reason = next.getByRole('textbox')
    try {
      await first.getByTestId('application-review-reject').click()
      await first.getByTestId('application-review-confirm-reject').click()
      await rejecting
      await next.getByTestId('application-review-reject').click()
      await reason.fill('Please add more detail.')
    } finally {
      release.resolve()
    }
    await expect(first.getByText('Rejected', { exact: true })).toBeVisible()
    await expect(reason).toHaveValue('Please add more detail.')
    await expect(reason).toBeFocused()

    const nextRejection = page.waitForRequest(endpoint)
    await next.getByTestId('application-review-confirm-reject').click()
    expect((await nextRejection).postData()).toContain('Please add more detail.')
    await expect(next.getByText('Rejected', { exact: true })).toBeVisible()
  })
})
