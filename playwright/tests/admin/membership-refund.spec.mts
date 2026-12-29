import { navigateTo } from '../../helpers/hydration.mts'
import {
  test,
  expect,
  protectPlaywrightHookTimeouts,
  type Page,
  type Request,
} from '../../helpers/test.mts'
import { openRadixDropdown, randomSuffix, requireTestValue } from '@vouchington/playwright'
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

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REFUNDABLE_CHARGES_PATH = '/api/v1/memberships/refundable-charges'

const baseCharge = {
  invoice_id: 'in_test_123',
  charge_id: 'ch_test_123',
  payment_intent_id: null,
  amount: { amount: 1999, currency: 'usd' },
  amount_refunded: { amount: 0, currency: 'usd' },
  created_at: '2024-01-01T00:00:00.000Z',
  description: 'Playwright community membership',
}

// The charge list changes only when the refund POST succeeds, so the reload assertions prove the
// panel refetched after the submit rather than depending on how many GETs happened before it.
async function stubRefundFlow(
  page: Page,
  flow: {
    memberId: string
    chargesBeforeRefund: Array<typeof baseCharge>
    chargesAfterRefund: Array<typeof baseCharge>
    refundResponse: {
      outcome: 'completed'
      refund: { id: string }
      cancellation_status: 'not_requested' | 'completed'
    }
  },
) {
  let charges = flow.chargesBeforeRefund
  let capturedPayload: RefundRequestPayload | null = null
  await page.route(`**${REFUNDABLE_CHARGES_PATH}*`, route => {
    if (!isMemberChargeLookup(route.request(), flow.memberId)) {
      return route.fulfill({ status: 400, json: { message: 'Expected the target member ID' } })
    }
    return route.fulfill({ json: { charges, operations: [] } })
  })
  await page.route('**/api/v1/memberships/refunds', route => {
    capturedPayload = route.request().postDataJSON() as RefundRequestPayload
    charges = flow.chargesAfterRefund
    return route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(flow.refundResponse),
    })
  })
  return { getPayload: () => capturedPayload }
}

function isMemberChargeLookup(request: Request, memberId: string): boolean {
  const url = new URL(request.url())
  const userIds = url.searchParams.getAll('user_id')
  return (
    request.method() === 'GET' &&
    url.pathname === REFUNDABLE_CHARGES_PATH &&
    userIds.length === 1 &&
    userIds[0] === memberId
  )
}

async function waitForRefundAndReload(page: Page, memberId: string): Promise<void> {
  const [, refreshedCharges] = await Promise.all([
    page.waitForResponse(
      res => res.url().includes('/api/v1/memberships/refunds') && res.request().method() === 'POST',
    ),
    page.waitForResponse(
      res =>
        res.request().method() === 'GET' && new URL(res.url()).pathname === REFUNDABLE_CHARGES_PATH,
    ),
  ])
  expect(new URL(refreshedCharges.url()).searchParams.getAll('user_id')).toStrictEqual([memberId])
  expect(refreshedCharges.ok()).toBe(true)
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
    const refundStub = await stubRefundFlow(page, {
      memberId: testUserId,
      chargesBeforeRefund: [baseCharge],
      chargesAfterRefund: [{ ...baseCharge, amount_refunded: { amount: 500, currency: 'usd' } }],
      refundResponse: {
        outcome: 'completed',
        refund: { id: 're_pw_goodwill' },
        cancellation_status: 'not_requested',
      },
    })

    await navigateTo(page, `/user/${testUserId}/admin`)
    await expect(page.getByTestId('membership-refund-title')).toBeVisible()
    await expect(page.getByTestId('membership-refund-form')).toBeVisible()
    await expect(page.getByTestId('membership-refund-charge-list')).toBeVisible()
    await expect(page.getByTestId('membership-refund-submit-button')).toContainText('Issue Refund')

    await openRadixDropdown(page.getByTestId('membership-refund-reason-select'))
    await page.getByTestId('membership-refund-reason-requested').click()
    await page.getByTestId('membership-refund-amount-input').fill('5.00')
    await page.getByTestId('membership-refund-note-textarea').fill('Partial goodwill credit')

    const responsesPromise = waitForRefundAndReload(page, testUserId)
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
      idempotency_key: expect.stringMatching(UUID_PATTERN),
    })

    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Goodwill refund issued',
    )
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
    const refundStub = await stubRefundFlow(page, {
      memberId: testUserId,
      chargesBeforeRefund: [baseCharge],
      chargesAfterRefund: [],
      refundResponse: {
        outcome: 'completed',
        refund: { id: 're_pw_revoke' },
        cancellation_status: 'completed',
      },
    })

    await navigateTo(page, `/user/${testUserId}/admin`)
    await expect(page.getByTestId('membership-refund-form')).toBeVisible()

    await page.getByTestId('membership-refund-revoke-checkbox').click()
    await expect(page.getByTestId('membership-refund-submit-button')).toContainText(
      'Refund & Revoke Access',
    )

    const responsesPromise = waitForRefundAndReload(page, testUserId)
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
      idempotency_key: expect.stringMatching(UUID_PATTERN),
    })
    expect(capturedPayload.amount).toBeUndefined()

    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Refund issued and access revoked',
    )
    await expect(page.getByTestId('membership-refund-empty')).toBeVisible()
  })
})
