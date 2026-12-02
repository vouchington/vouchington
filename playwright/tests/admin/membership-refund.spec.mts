import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { openRadixDropdown, randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { createTestUser } from '../../../backend/test-helpers/index.mts'

interface RefundRequestPayload {
  user_id: string
  charge_id: string
  invoice_id: string | null
  payment_intent_id: string | null
  reason: string
  cancel: boolean
  amount?: { amount: number; currency: string }
  note: string | null
  idempotency_key: string
}

const baseCharge = {
  invoice_id: 'in_test_123',
  charge_id: 'ch_test_123',
  payment_intent_id: null,
  amount: { amount: 1999, currency: 'usd' },
  amount_refunded: { amount: 0, currency: 'usd' },
  created_at: '2024-01-01T00:00:00.000Z',
  description: 'Playwright community membership',
}

async function stubRefundableCharges(
  page: Page,
  responses: Array<{ charges: Array<typeof baseCharge> }>,
) {
  let callCount = 0
  await page.route('**/api/v1/memberships/refundable-charges*', route => {
    const body = responses[Math.min(callCount++, responses.length - 1)]!
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    })
  })
}

async function stubRefundSubmit(
  page: Page,
  responseBody: {
    outcome: 'completed'
    refund: { id: string }
    cancellation_status: 'not_requested' | 'completed'
  },
) {
  let capturedPayload: RefundRequestPayload | null = null
  await page.route('**/api/v1/memberships/refunds', route => {
    capturedPayload = route.request().postDataJSON() as RefundRequestPayload
    return route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(responseBody),
    })
  })
  return { getPayload: () => capturedPayload }
}

function waitForRefundAndReload(page: Page) {
  return Promise.all([
    page.waitForResponse(
      res => res.url().includes('/api/v1/memberships/refunds') && res.request().method() === 'POST',
    ),
    page.waitForResponse(
      res =>
        res.url().includes('/api/v1/memberships/refundable-charges') &&
        res.request().method() === 'GET',
    ),
  ])
}

let testUserId = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const random = randomSuffix()
  const usernameSuffix = random.replaceAll(/\d/g, digit => 'abcdefghij'[Number(digit)])
  const user = requireTestValue(
    await createTestUser({ username: `refund-e2e-${usernameSuffix}` }),
    'Failed to create test user',
  )
  testUserId = user.id
})

test.describe('Membership Refund Panel — Admin', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('submits a partial goodwill refund, resets the form, and reloads charges', async ({
    page,
  }) => {
    await stubRefundableCharges(page, [
      { charges: [baseCharge] },
      { charges: [{ ...baseCharge, amount_refunded: { amount: 500, currency: 'usd' } }] },
    ])
    const refundStub = await stubRefundSubmit(page, {
      outcome: 'completed',
      refund: { id: 're_pw_goodwill' },
      cancellation_status: 'not_requested',
    })

    await navigateTo(page, `/user/${testUserId}/admin`)
    await expect(page.getByTestId('membership-refund-title')).toBeVisible()
    await expect(page.getByTestId('membership-refund-form')).toBeVisible()
    await expect(page.getByTestId('membership-refund-charge-list')).toBeVisible()
    await expect(page.getByTestId('membership-refund-submit-button')).toContainText('Issue Refund')

    await openRadixDropdown(page.getByTestId('membership-refund-reason-select'))
    await page.getByRole('option', { name: 'Requested by customer' }).click()
    await page.getByTestId('membership-refund-amount-input').fill('5.00')
    await page.getByTestId('membership-refund-note-textarea').fill('Partial goodwill credit')

    const responsesPromise = waitForRefundAndReload(page)
    await page.getByTestId('membership-refund-submit-button').click()
    await responsesPromise

    const capturedPayload = requireTestValue(
      refundStub.getPayload(),
      'Expected POST /api/v1/memberships/refunds payload to be captured',
    )
    expect(capturedPayload).toMatchObject({
      user_id: testUserId,
      charge_id: 'ch_test_123',
      invoice_id: 'in_test_123',
      payment_intent_id: null,
      reason: 'requested',
      cancel: false,
      amount: { amount: 500, currency: 'usd' },
      note: 'Partial goodwill credit',
      idempotency_key: expect.any(String),
    })
    expect(capturedPayload.idempotency_key.length).toBeGreaterThan(0)

    await expect(page.getByText('Goodwill refund issued')).toBeVisible()
    await expect(page.getByTestId('membership-refund-amount-input')).toHaveValue('')
    await expect(page.getByTestId('membership-refund-note-textarea')).toHaveValue('')
    await expect(page.getByTestId('membership-refund-charge-option')).toContainText(
      '$5.00 already refunded',
    )
  })

  // Server-side refund execution and membership revocation require STRIPE_SECRET_KEY and are covered
  // by backend/api/v1/memberships/refund.test.mts and
  // backend/services/memberships/refund-reconciliation/administrator-cancellation.test.mts.
  test('submits a full refund with cancel=true and shows empty refundable charges after reload', async ({
    page,
  }) => {
    await stubRefundableCharges(page, [{ charges: [baseCharge] }, { charges: [] }])
    const refundStub = await stubRefundSubmit(page, {
      outcome: 'completed',
      refund: { id: 're_pw_revoke' },
      cancellation_status: 'completed',
    })

    await navigateTo(page, `/user/${testUserId}/admin`)
    await expect(page.getByTestId('membership-refund-form')).toBeVisible()

    await page.getByTestId('membership-refund-revoke-checkbox').click()
    await expect(page.getByTestId('membership-refund-submit-button')).toContainText(
      'Refund & Revoke Access',
    )

    const responsesPromise = waitForRefundAndReload(page)
    await page.getByTestId('membership-refund-submit-button').click()
    await responsesPromise

    const capturedPayload = requireTestValue(
      refundStub.getPayload(),
      'Expected POST /api/v1/memberships/refunds payload to be captured',
    )
    expect(capturedPayload).toMatchObject({
      user_id: testUserId,
      charge_id: 'ch_test_123',
      invoice_id: 'in_test_123',
      payment_intent_id: null,
      reason: 'goodwill',
      cancel: true,
      note: null,
      idempotency_key: expect.any(String),
    })
    expect(capturedPayload.amount).toBeUndefined()
    expect(capturedPayload.idempotency_key.length).toBeGreaterThan(0)

    await expect(page.getByText('Refund issued and access revoked')).toBeVisible()
    await expect(page.getByTestId('membership-refund-empty')).toBeVisible()
  })
})
