import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { cookieOrigin } from '../../helpers/cookie-origin.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import {
  createTestMembership,
  createTestSku,
} from '../../../backend/test-helpers/entities/memberships.mts'
import { seedMembershipCheckout } from '../../../backend/test-helpers/membership-checkout.mts'
import { randomSuffix } from '@vouchington/playwright'

type CatalogProduct = {
  id: string
  plan: string
  interval: string
}

async function getCatalogProductId(
  page: Page,
  plan: 'plus' | 'pro',
  interval: 'monthly' | 'yearly',
): Promise<string> {
  const response = await apiRequest(page, 'GET', '/api/v1/memberships/plans')
  expect(response.ok()).toBe(true)
  const { products } = (await response.json()) as { products: CatalogProduct[] }
  const match = products.find(product => product.plan === plan && product.interval === interval)
  if (!match) {
    throw new Error(`Missing ${plan} ${interval} product in /api/v1/memberships/plans`)
  }
  return match.id
}

// The purchase-intent endpoint rejects an idempotency key that is not a UUID.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type PurchaseIntentRequestBody = {
  provider?: unknown
  product_id?: unknown
  idempotency_key?: unknown
}

type BillingPortalRequestBody = {
  return_url?: unknown
}

async function stubStripePurchaseIntent(page: Page, checkoutUrl: string, returnUrl?: string) {
  let capturedMethod: string | undefined
  let capturedBody: PurchaseIntentRequestBody | undefined

  await page.route('**/api/v1/membership-purchase-intents', async route => {
    capturedMethod = route.request().method()
    const body = route.request().postDataJSON() as PurchaseIntentRequestBody
    capturedBody = body
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        purchase_intent: {
          id: '019c0000-0000-7000-8000-000000000101',
          provider: 'stripe',
          product_id: body.product_id,
          launch: {
            kind: 'stripe_checkout',
            checkout_url: checkoutUrl,
          },
          replayed: false,
        },
      }),
    })
  })

  const returnLink = returnUrl ? `<a href="${returnUrl}">Complete checkout</a>` : ''
  await page.route('https://checkout.stripe.test/**', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<html><body><h1>Stripe Checkout</h1>${returnLink}</body></html>`,
    })
  })

  return {
    getCapturedRequest: () => ({ method: capturedMethod, body: capturedBody }),
  }
}

function waitForPurchaseIntentResponse(page: Page) {
  return page.waitForResponse(
    resp =>
      resp.url().includes('/api/v1/membership-purchase-intents') &&
      resp.request().method() === 'POST',
  )
}

test.describe('Plans Page', () => {
  test.beforeEach(async ({ page }) => {
    await setFeatureFlags(page, { memberships: true, membershipStripeBilling: true })
  })

  test('routes signed-out subscribe clicks to login without creating an intent', async ({
    page,
  }) => {
    let purchaseIntentRequested = false
    await page.route('**/api/v1/membership-purchase-intents', async route => {
      purchaseIntentRequested = true
      await route.fulfill({
        status: 599,
        contentType: 'text/plain',
        body: 'unexpected purchase intent request',
      })
    })

    await navigateTo(page, '/plans')
    await expect(page.getByTestId('plans-page-heading')).toContainText('Plans')
    await expect(page.getByTestId('plan-comparison-column-plus')).toBeVisible()
    await expect(page.getByTestId('plan-comparison-column-pro')).toBeVisible()
    await expect(page.getByTestId('plan-billing-monthly-button')).toBeVisible()
    await expect(page.getByTestId('plan-billing-yearly-button')).toBeVisible()
    await expect(page.getByTestId('subscribe-to-plus-button')).toBeVisible()
    await expect(page.getByTestId('subscribe-to-pro-button')).toBeVisible()
    await expect(page.getByTestId('subscribe-to-plus-button')).toHaveAttribute(
      'href',
      '/login?next=%2Fplans&intent=subscribe',
    )
    await expect(page.getByTestId('subscribe-to-pro-button')).toHaveAttribute(
      'href',
      '/login?next=%2Fplans&intent=subscribe',
    )
    await page.getByTestId('subscribe-to-plus-button').click()

    await expect(page).toHaveURL(/\/login\?next=%2Fplans&intent=subscribe$/)
    expect(purchaseIntentRequested).toBe(false)
  })

  test('keeps the selected interval and plan locked until checkout redirects', async ({ page }) => {
    await withCleanUser(page)
    const url = 'https://checkout.stripe.test/c/pay/cs_pw_pending'
    await stubStripePurchaseIntent(page, url)
    const release = Promise.withResolvers<void>()
    await page.route('**/api/v1/membership-purchase-intents', route =>
      release.promise.then(() => route.fallback()),
    )
    await navigateTo(page, '/plans')
    const plus = page.getByTestId('subscribe-to-plus-button')
    try {
      await plus.click()
      await expect(plus).toHaveAttribute('aria-busy', 'true')
      await expect(plus).toBeDisabled()
      await expect(page.getByTestId('plan-billing-yearly-button')).toBeDisabled()
      await expect(page.getByTestId('plan-billing-monthly-button')).toBeDisabled()
      await expect(page.getByTestId('subscribe-to-pro-button')).toBeDisabled()
    } finally {
      release.resolve()
    }
    await expect(page).toHaveURL(url)
  })

  test('starts yearly Plus checkout and shows the active plan on return', async ({ page }) => {
    const user = await withCleanUser(page)
    const plusYearlyProductId = await getCatalogProductId(page, 'plus', 'yearly')
    const plusMonthlyProductId = await getCatalogProductId(page, 'plus', 'monthly')
    expect(plusYearlyProductId).not.toBe(plusMonthlyProductId)
    // Reuse the Playwright seed identity. The simulated paid event is always in test mode,
    // while the browser catalog can be seeded in a different provider environment.
    const price = await createTestSku({
      plan: 'plus',
      interval: 'yearly',
      provider_environment: 'test',
      provider_application_id: 'voucha-web',
      stripe_price_id: 'price_playwright_plus_yearly',
      sku_id: 'voucha_membership_v1_plus_yearly_usd',
      price_minor_units: 5000,
    })
    expect(price.id).toBe(plusYearlyProductId)
    const checkoutId = await seedMembershipCheckout(
      user.id,
      price.id,
      price.membership_provider_product_id,
    )
    const checkoutUrl = `https://checkout.stripe.test/c/pay/${checkoutId}`
    const stub = await stubStripePurchaseIntent(
      page,
      checkoutUrl,
      new URL(`/my/membership?checkout=success&session_id=${checkoutId}`, cookieOrigin()).href,
    )

    await navigateTo(page, '/plans')
    await expect(page.getByTestId('free-plan-card-current-plan')).toBeVisible()
    await expect(page.getByTestId('free-plan-card-current-plan')).toBeDisabled()
    await expect(page.getByTestId('plans-retry-membership')).toHaveCount(0)
    await expect(page.getByTestId('plan-feature-label-trigger').first()).toBeAttached()

    await page.getByTestId('plan-billing-yearly-button').click()
    const plusCard = page.getByTestId('paid-plan-card').filter({
      has: page.getByTestId('subscribe-to-plus-button'),
    })
    await expect(plusCard.getByTestId('paid-plan-card-price')).toHaveText(/^\$50(?:\.00)?\/yr$/)
    const intentResponsePromise = waitForPurchaseIntentResponse(page)
    await page.getByTestId('subscribe-to-plus-button').click()

    await intentResponsePromise
    const captured = stub.getCapturedRequest()
    expect(captured.method).toBe('POST')
    expect(captured.body).toStrictEqual({
      provider: 'stripe',
      product_id: plusYearlyProductId,
      idempotency_key: expect.stringMatching(UUID_PATTERN),
    })
    await expect(page).toHaveURL(checkoutUrl)

    const returning = page.waitForRequest(request => {
      if (!request.isNavigationRequest()) return false
      const url = new URL(request.url())
      return (
        url.pathname === '/my/membership' &&
        url.searchParams.get('checkout') === 'success' &&
        url.searchParams.get('session_id') === checkoutId
      )
    })
    await page.getByRole('link', { name: 'Complete checkout' }).click()
    await returning
    await expect(page.getByTestId('membership-plan-name')).toContainText(/plus Plan/i)
    await expect(page.getByTestId('membership-status-badge')).toContainText('Active')
    await expect(page).toHaveURL('/my/membership')
  })

  test('allows granted Plus member to start Pro upgrade checkout from /plans', async ({ page }) => {
    const user = await withCleanUser(page)
    const proMonthlyProductId = await getCatalogProductId(page, 'pro', 'monthly')
    await createTestMembership({ user_id: user.id, plan: 'plus' })
    const checkoutUrl = 'https://checkout.stripe.test/c/pay/cs_pw_pro_upgrade'
    const stub = await stubStripePurchaseIntent(page, checkoutUrl)

    await navigateTo(page, '/plans')
    await expect(page.getByTestId('paid-plan-card-current-plan')).toBeVisible()
    await expect(page.getByTestId('paid-plan-card-current-plan')).toBeDisabled()

    const intentResponsePromise = waitForPurchaseIntentResponse(page)
    await page.getByTestId('subscribe-to-pro-button').click()

    await intentResponsePromise
    const captured = stub.getCapturedRequest()
    expect(captured.method).toBe('POST')
    expect(captured.body).toStrictEqual({
      provider: 'stripe',
      product_id: proMonthlyProductId,
      idempotency_key: expect.stringMatching(UUID_PATTERN),
    })
    await expect(page).toHaveURL(checkoutUrl)
  })

  test('opens Stripe billing portal for active Stripe subscriber from /plans', async ({ page }) => {
    const user = await withCleanUser(page)
    await createTestMembership({
      user_id: user.id,
      plan: 'plus',
      stripe_customer_id: `cus_pw_${randomSuffix()}`,
    })

    let capturedMethod: string | undefined
    let capturedBody: BillingPortalRequestBody | undefined
    const portalUrl = 'https://billing.stripe.test/session/bps_plans'

    await page.route('**/api/v1/memberships/billing-portal-sessions', async route => {
      capturedMethod = route.request().method()
      capturedBody = route.request().postDataJSON() as BillingPortalRequestBody
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          portal_session: {
            url: portalUrl,
          },
        }),
      })
    })
    await page.route('https://billing.stripe.test/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<html><body><h1>Stripe Billing Portal</h1></body></html>',
      })
    })

    await navigateTo(page, '/my/membership')
    await expect(page.getByTestId('billing-portal-button-open-billing-portal')).toBeVisible()

    const sidebar = await ensureSidebarOpen(page)
    await sidebar.getByTestId('sidebar-footer-more-toggle').click()
    await sidebar.getByTestId('footer-site-link-plans').click()
    await expect(page).toHaveURL('/plans')
    await expect(page.getByTestId('billing-portal-button-open-billing-portal')).toBeVisible()

    await page.getByTestId('billing-portal-button-open-billing-portal').click()
    await expect(page).toHaveURL(portalUrl)
    expect(capturedMethod).toBe('POST')
    expect(capturedBody).toStrictEqual({ return_url: '/plans' })
  })
})
