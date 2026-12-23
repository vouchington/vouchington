import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SubscriptionMembership } from '@/types/api-responses'

const { mockCreateBillingPortalSession } = vi.hoisted(() => ({
  mockCreateBillingPortalSession: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client'), () => ({
  createBillingPortalSession: mockCreateBillingPortalSession,
}))

import { MembershipStatus } from '../membership-status'

const originalLocation = Object.getOwnPropertyDescriptor(window, 'location')!

const membership: SubscriptionMembership = {
  __entity_type: 'membership',
  id: 'membership-1',
  user_id: 'user-1',
  plan: 'plus',
  status: 'active',
  started_at: '2026-01-01T12:00:00.000Z',
  expires_at: '2026-02-02T12:00:00.000Z',
  has_stripe_subscription: true,
  granted_by_id: null,
  cancelled_at: null,
  expired_at: null,
  past_due_at: null,
  paused_at: null,
  should_cancel_at_period_end: false,
  latest_change_id: null,
  created_at: '2026-01-01T12:00:00.000Z',
  updated_at: '2026-01-01T12:00:00.000Z',
  sku: {
    id: 'sku-1',
    plan: 'plus',
    price: { amount: 5000, currency: 'usd' },
    interval: 'yearly',
    stripe_price_id: 'price-1',
    retired_at: null,
  },
}

describe('MembershipStatus billing portal', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: { href: '' } })
  })

  afterEach(() => {
    Object.defineProperty(window, 'location', originalLocation)
  })

  it('blocks a second click while the portal opens, then goes to it', async () => {
    const session = Promise.withResolvers<{ portal_session: { url: string } }>()
    mockCreateBillingPortalSession.mockReturnValue(session.promise)
    render(<MembershipStatus membership={membership} />)

    fireEvent.click(screen.getByRole('button', { name: 'Manage Billing' }))
    expect(screen.getByRole('button')).toBeDisabled()
    expect(mockCreateBillingPortalSession).toHaveBeenCalledExactlyOnceWith('/my/membership')

    session.resolve({ portal_session: { url: 'https://billing.example/session' } })
    await waitFor(() => expect(window.location.href).toBe('https://billing.example/session'))
    expect(screen.getByRole('button', { name: 'Manage Billing' })).toBeEnabled()
  })
})
