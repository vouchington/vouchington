import { navigateTo, waitForHydrated } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { cookieOrigin } from '../../helpers/cookie-origin.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import {
  createTestMembership,
  updateTestMembershipExpiresAt,
} from '../../../backend/test-helpers/entities/memberships.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'

const CHECKOUT_RETURN_PATH = '/my/membership?checkout=success'
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000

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

  test('starts yearly Plus checkout and activates the plan after the Stripe return', async ({
    page,
  }) => {
    const user = await withCleanUser(page)
    const plusYearlyProductId = await getCatalogProductId(page, 'plus', 'yearly')
    const plusMonthlyProductId = await getCatalogProductId(page, 'plus', 'monthly')
    expect(plusYearlyProductId).not.toBe(plusMonthlyProductId)
    const checkoutUrl = 'https://checkout.stripe.test/c/pay/cs_pw_plus_yearly'
    const stub = await stubStripePurchaseIntent(
      page,
      checkoutUrl,
      new URL(CHECKOUT_RETURN_PATH, cookieOrigin()).href,
    )

    await navigateTo(page, '/plans')
    await expect(page.getByTestId('free-plan-card-current-plan')).toBeVisible()
    await expect(page.getByTestId('free-plan-card-current-plan')).toBeDisabled()
    await expect(page.getByTestId('plan-feature-label-trigger').first()).toBeAttached()

    await page.getByTestId('plan-billing-yearly-button').click()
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

    await page.getByRole('link', { name: 'Complete checkout' }).click()
    await expect(page).toHaveURL(CHECKOUT_RETURN_PATH)
    await waitForHydrated(page)
    await expect(page.getByRole('heading', { name: 'Payment received' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Check Again' })).toBeVisible()
    await expect(page.getByTestId('membership-plan-name')).toHaveCount(0)

    // Stands in for the invoice.paid worker run that activates the membership.
    const membership = await createTestMembership({
      user_id: user.id,
      plan: 'plus',
      status: 'active',
      stripe_customer_id: `cus_pw_${randomSuffix()}`,
    })
    await updateTestMembershipExpiresAt(membership.id, new Date(Date.now() + THIRTY_DAYS_MS))

    const statusResponse = page.waitForResponse('**/api/v1/memberships/me')
    await page.getByRole('button', { name: 'Check Again' }).click()
    expect((await statusResponse).ok()).toBe(true)
    await expect(page.getByTestId('membership-plan-name')).toContainText(/plus Plan/i)
    await expect(page.getByTestId('membership-status-badge')).toContainText('active')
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
    await expect(page.getByTestId('membership-status-manage-billing-portal')).toBeVisible()

    const sidebar = await ensureSidebarOpen(page)
    await sidebar.getByTestId('footer-site-link-plans').click()
    await expect(page).toHaveURL('/plans')
    await expect(page.getByTestId('billing-portal-button-open-billing-portal')).toBeVisible()

    await page.getByTestId('billing-portal-button-open-billing-portal').click()

    await expect(page).toHaveURL(portalUrl)
    expect(capturedMethod).toBe('POST')
    expect(capturedBody).toStrictEqual({ return_url: '/plans' })
  })
})
