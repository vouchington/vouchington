import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { cookieOrigin } from '../../helpers/cookie-origin.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import {
  createTestMembership,
  createTestSku,
  updateTestMembershipCancelAtPeriodEnd,
  updateTestMembershipExpiresAt,
} from '../../../backend/test-helpers/entities/memberships.mts'
import { updateMembershipFromEvent } from '../../../backend/services/memberships/update.mts'

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000
const BILLING_PORTAL_ENDPOINT = '**/api/v1/memberships/billing-portal-sessions'
const PORTAL_RETURN_HTML = (origin: string) =>
  `<!doctype html><html><body><a data-pw="stub-portal-return" href="${origin}/my/membership">Return to Voucha</a></body></html>`

async function stubBillingPortalSession(
  page: Page,
  portalUrl: string,
  onRequest: (rawBody: string | null) => void = () => {},
): Promise<void> {
  await page.route(BILLING_PORTAL_ENDPOINT, async route => {
    onRequest(route.request().postData())
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ portal_session: { url: portalUrl } }),
    })
  })
}

async function openBillingPortal(page: Page) {
  const portalResponsePromise = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === '/api/v1/memberships/billing-portal-sessions' &&
      response.request().method() === 'POST',
  )
  await page.getByTestId('membership-status-manage-billing-portal').click()
  return portalResponsePromise
}

test.describe('My Membership', () => {
  test.beforeEach(async ({ page }) => {
    await setFeatureFlags(page, { memberships: true, membershipStripeBilling: true })
  })

  test('free member navigates from /my/membership to /plans via View Plans', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/my/membership')

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Membership')
    await expect(page.getByText("You don't have an active membership.")).toBeVisible()

    await page.getByTestId('membership-view-plans').click()

    await expect(page).toHaveURL(/\/plans$/)
    await expect(page.getByTestId('plans-page-heading')).toBeVisible()
    await expect(page.getByTestId('free-plan-card-current-plan')).toBeVisible()
  })

  test('shows an active Plus membership and opens the billing portal', async ({ page }) => {
    const user = await withCleanUser(page)
    await navigateTo(page, '/my/membership')

    await expect(page.getByTestId('membership-view-plans')).toBeVisible()

    // The checkout-return activating state is covered by the next test (#7199); invoice.paid processing is covered by backend/workers/memberships/processors/__tests__/stripe-event.mock.test.mts (ensureMembershipFromStripeSubscription calls Stripe via getStripeClient(), which has no STRIPE_SECRET_KEY in CI Playwright).
    const membership = await createTestMembership({
      user_id: user.id,
      plan: 'plus',
      status: 'active',
      stripe_customer_id: `cus_pw_${randomSuffix()}`,
    })
    await updateTestMembershipExpiresAt(membership.id, new Date(Date.now() + THIRTY_DAYS_MS))

    await reloadPage(page)

    await expect(page.getByTestId('membership-plan-name')).toContainText(/plus Plan/i)
    await expect(page.getByTestId('membership-status-badge')).toContainText('active')
    await expect(page.getByText(/Renews/)).toBeVisible()

    let capturedBody = ''
    const portalUrl = 'https://billing.stripe.test/session/bps_my'
    await stubBillingPortalSession(page, portalUrl, rawBody => {
      capturedBody = rawBody ?? ''
    })
    await page.route('https://billing.stripe.test/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: PORTAL_RETURN_HTML(cookieOrigin()),
      })
    })

    const portalResponse = await openBillingPortal(page)
    expect(portalResponse.status()).toBe(200)

    expect(JSON.parse(capturedBody)).toStrictEqual({ return_url: '/my/membership' })
    await expect(page).toHaveURL(portalUrl)
  })

  test('shows the activating state after checkout return, then the active plan without a reload', async ({
    page,
  }) => {
    const user = await withCleanUser(page)
    // ast-grep-ignore: playwright-no-query-string-navigation -- the Stripe checkout return URL is the deep link under test
    await navigateTo(page, '/my/membership?checkout=success')

    await expect(page.getByRole('heading', { name: 'Payment received' })).toBeVisible()
    await expect(
      page.getByText('Activating your membership. This page updates automatically.'),
    ).toBeVisible()
    await expect(page.getByTestId('membership-plan-name')).toHaveCount(0)

    // Stands in for the invoice.paid worker run that activates the membership.
    const membership = await createTestMembership({
      user_id: user.id,
      plan: 'plus',
      status: 'active',
      stripe_customer_id: `cus_pw_${randomSuffix()}`,
    })
    await updateTestMembershipExpiresAt(membership.id, new Date(Date.now() + THIRTY_DAYS_MS))

    await expect(page.getByTestId('membership-plan-name')).toContainText(/plus Plan/i)
    await expect(page.getByTestId('membership-status-badge')).toContainText('active')
    await expect(page).toHaveURL(/\/my\/membership$/)
  })

  test('shows cancel-at-period-end state after billing portal cancellation and persists across reload', async ({
    page,
  }) => {
    const user = await withCleanUser(page)
    const membership = await createTestMembership({
      user_id: user.id,
      plan: 'plus',
      status: 'active',
      stripe_customer_id: `cus_pw_${randomSuffix()}`,
    })
    const portalUrl = 'https://billing.stripe.test/session/cancel'

    await stubBillingPortalSession(page, portalUrl)
    await page.route(portalUrl, async route => {
      await updateTestMembershipCancelAtPeriodEnd(membership.id, true)
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: PORTAL_RETURN_HTML(cookieOrigin()),
      })
    })

    await navigateTo(page, '/my/membership')

    await expect(page.getByTestId('membership-status-badge')).toContainText('active')
    await expect(page.getByText('Cancels at end of period')).toHaveCount(0)

    const portalResponse = await openBillingPortal(page)
    expect(portalResponse.status()).toBe(200)
    await page.getByTestId('stub-portal-return').click()

    await expect(page).toHaveURL(/\/my\/membership$/)
    await expect(page.getByTestId('membership-status-badge')).toContainText('active')
    await expect(page.getByText('Cancels at end of period')).toBeVisible()

    await reloadPage(page)
    await expect(page.getByText('Cancels at end of period')).toBeVisible()
  })

  test('reflects Plus to Pro upgrade after billing portal return and persists across reload', async ({
    page,
  }) => {
    const user = await withCleanUser(page)
    const suffix = randomSuffix()
    const customerId = `cus_pw_${suffix}`
    const subscriptionId = `sub_pw_${suffix}`

    const membership = await createTestMembership({
      user_id: user.id,
      plan: 'plus',
      status: 'active',
      stripe_customer_id: customerId,
      stripe_subscription_id: subscriptionId,
    })
    const proSku = await createTestSku({ plan: 'pro' })

    const portalUrl = 'https://billing.stripe.test/session/upgrade'
    await stubBillingPortalSession(page, portalUrl)
    await page.route(portalUrl, async route => {
      await updateMembershipFromEvent(
        { membershipId: membership.id, skuId: proSku.id },
        async () => {},
      )
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: PORTAL_RETURN_HTML(cookieOrigin()),
      })
    })

    await navigateTo(page, '/my/membership')

    await expect(page.getByTestId('membership-plan-name')).toContainText(/plus Plan/i)

    const portalResponse = await openBillingPortal(page)
    expect(portalResponse.status()).toBe(200)
    await page.getByTestId('stub-portal-return').click()

    await expect(page).toHaveURL(/\/my\/membership$/)
    await expect(page.getByTestId('membership-plan-name')).toContainText(/pro Plan/i)
    await expect(page.getByTestId('membership-status-badge')).toContainText('active')

    await reloadPage(page)
    await expect(page.getByTestId('membership-plan-name')).toContainText(/pro Plan/i)
  })

  test('redirects signed-out visitors to login', { tag: '@smoke' }, async ({ page }) => {
    await navigateTo(page, '/my/membership')

    await expect(page).toHaveURL(/\/login/)
  })
})
