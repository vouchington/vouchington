import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { createTestMembership } from '../../../backend/test-helpers/entities/memberships.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'

type PurchaseIntentRequestBody = {
  provider?: unknown
  product_id?: unknown
  idempotency_key?: unknown
}

type BillingPortalRequestBody = {
  return_url?: unknown
}

async function stubStripePurchaseIntent(page: Page, checkoutUrl: string) {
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

  await page.route('https://checkout.stripe.test/**', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<html><body><h1>Stripe Checkout</h1></body></html>',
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

  test('starts signed-in Stripe checkout for yearly Plus from /plans', async ({ page }) => {
    await withCleanUser(page)
    const checkoutUrl = 'https://checkout.stripe.test/c/pay/cs_pw_plus_yearly'
    const stub = await stubStripePurchaseIntent(page, checkoutUrl)

    await navigateTo(page, '/plans')
    await expect(page.getByTestId('free-plan-card-current-plan')).toBeVisible()
    await expect(page.getByTestId('free-plan-card-current-plan')).toBeDisabled()
    await expect(page.getByTestId('plan-feature-label-trigger').first()).toBeAttached()

    await page.getByTestId('plan-billing-yearly-button').click()
    const intentResponsePromise = waitForPurchaseIntentResponse(page)
    await page.getByTestId('subscribe-to-plus-button').click()

    const intentResponse = await intentResponsePromise
    expect(intentResponse.status()).toBe(201)
    const captured = stub.getCapturedRequest()
    expect(captured.method).toBe('POST')
    expect(captured.body).toStrictEqual({
      provider: 'stripe',
      product_id: expect.any(String),
      idempotency_key: expect.any(String),
    })
    expect(captured.body?.product_id).toMatch(/\S/)
    expect(captured.body?.idempotency_key).toMatch(/\S/)
    await expect(page).toHaveURL(checkoutUrl)
  })

  test('allows granted Plus member to start Pro upgrade checkout from /plans', async ({ page }) => {
    const user = await withCleanUser(page)
    await createTestMembership({ user_id: user.id, plan: 'plus' })
    const checkoutUrl = 'https://checkout.stripe.test/c/pay/cs_pw_pro_upgrade'
    const stub = await stubStripePurchaseIntent(page, checkoutUrl)

    await navigateTo(page, '/plans')
    await expect(page.getByTestId('paid-plan-card-current-plan')).toBeVisible()
    await expect(page.getByTestId('paid-plan-card-current-plan')).toBeDisabled()

    const intentResponsePromise = waitForPurchaseIntentResponse(page)
    await page.getByTestId('subscribe-to-pro-button').click()

    const intentResponse = await intentResponsePromise
    expect(intentResponse.status()).toBe(201)
    const captured = stub.getCapturedRequest()
    expect(captured.method).toBe('POST')
    expect(captured.body).toStrictEqual({
      provider: 'stripe',
      product_id: expect.any(String),
      idempotency_key: expect.any(String),
    })
    expect(captured.body?.product_id).toMatch(/\S/)
    expect(captured.body?.idempotency_key).toMatch(/\S/)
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
        status: 201,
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

    await navigateTo(page, '/plans')
    await expect(page.getByTestId('billing-portal-button-open-billing-portal')).toBeVisible()

    const portalResponsePromise = page.waitForResponse(
      resp =>
        resp.url().includes('/api/v1/memberships/billing-portal-sessions') &&
        resp.request().method() === 'POST',
    )
    await page.getByTestId('billing-portal-button-open-billing-portal').click()

    const portalResponse = await portalResponsePromise
    expect(portalResponse.status()).toBe(201)
    expect(capturedMethod).toBe('POST')
    expect(capturedBody).toStrictEqual({ return_url: '/plans' })
    await expect(page).toHaveURL(portalUrl)
  })
})
