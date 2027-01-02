import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordStripeSubscriptionLeftBilling } from './stripe-subscription-left-billing.mts'

// Mirrors vitest.setup.sentry-mock.mts; kept local so this .mock test owns its vi.mock().
const sentryMocks = vi.hoisted(() => {
  const key = 'vouchaSentryMocks'
  const globalMocks = globalThis as typeof globalThis & {
    [key]?: {
      init: ReturnType<typeof vi.fn<VitestLooseMock>>
      captureException: ReturnType<typeof vi.fn<VitestLooseMock>>
      captureMessage: ReturnType<typeof vi.fn<VitestLooseMock>>
      flush: ReturnType<typeof vi.fn<VitestLooseMock>>
      addBreadcrumb: ReturnType<typeof vi.fn<VitestLooseMock>>
    }
  }
  const mocks = globalMocks[key] ?? {
    init: vi.fn<VitestLooseMock>(),
    captureException: vi.fn<VitestLooseMock>(),
    captureMessage: vi.fn<VitestLooseMock>(),
    flush: vi.fn<VitestLooseMock>(() => Promise.resolve(true)),
    addBreadcrumb: vi.fn<VitestLooseMock>(),
  }
  globalMocks[key] = mocks
  return mocks
})

vi.mock<typeof import('@sentry/node')>(import('@sentry/node'), () => ({
  ...sentryMocks,
  default: sentryMocks,
}))

const captureMessage = sentryMocks.captureMessage

describe('recordStripeSubscriptionLeftBilling', () => {
  beforeEach(() => captureMessage.mockClear())

  it('raises one issue per second subscription with both ids and the reason', () => {
    recordStripeSubscriptionLeftBilling({
      subscriptionId: 'sub_second',
      keptSubscriptionId: 'sub_kept',
      keptSubscriptionStatus: 'past_due',
      reason: 'kept-subscription-not-current',
    })

    expect(captureMessage).toHaveBeenCalledExactlyOnceWith('stripe_subscription_left_billing', {
      level: 'error',
      fingerprint: ['stripe_subscription_left_billing', 'sub_second'],
      tags: {
        reason: 'stripe_subscription_left_billing',
        left_billing_reason: 'kept-subscription-not-current',
      },
      extra: {
        subscriptionId: 'sub_second',
        keptSubscriptionId: 'sub_kept',
        keptSubscriptionStatus: 'past_due',
      },
    })
  })

  it('logs the same ids and reason outside test mode', () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      vi.stubEnv('NODE_ENV', 'development')
      recordStripeSubscriptionLeftBilling({
        subscriptionId: 'sub_second',
        keptSubscriptionId: 'sub_kept',
        keptSubscriptionStatus: 'active',
        reason: 'not-bought-through-checkout',
      })

      expect(consoleWarn).toHaveBeenCalledExactlyOnceWith(
        'Second Stripe subscription left billing',
        {
          event: 'stripe_subscription_left_billing',
          reason: 'not-bought-through-checkout',
          subscriptionId: 'sub_second',
          keptSubscriptionId: 'sub_kept',
          keptSubscriptionStatus: 'active',
        },
      )
    } finally {
      vi.unstubAllEnvs()
      consoleWarn.mockRestore()
    }
  })
})
