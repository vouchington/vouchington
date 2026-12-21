import { afterEach, describe, expect, it, vi } from 'vitest'
import * as checkout from '@modules/stripe/checkout'
import { createTestUser } from '@voucha/test-helpers'
import {
  paidMembershipCheckout,
  seedMembershipCheckout,
} from '@voucha/test-helpers/membership-checkout'
import { confirmCheckout } from './confirm-checkout.mts'

describe('confirmCheckout', () => {
  afterEach(() => vi.restoreAllMocks())

  it('only includes the committed overview for the owner of a paid membership checkout', async () => {
    const user = await createTestUser()
    const other = await createTestUser()
    const id = await seedMembershipCheckout(user.id)
    const session = await paidMembershipCheckout(id)
    const retrieve = vi
      .spyOn(checkout, 'retrieveCheckoutSession')
      .mockResolvedValueOnce({ ...session, payment_status: 'unpaid' } as never)
      .mockResolvedValue(session as never)

    expect(await confirmCheckout(user.id, 'membership', id)).toEqual({ pending: true })
    expect(await confirmCheckout(other.id, 'membership', id)).toEqual({ pending: false })
    expect(await confirmCheckout(user.id, 'membership', id)).toMatchObject({
      pending: false,
      overview: { membership: { user_id: user.id, plan: 'plus', status: 'active' } },
    })
    expect(retrieve).toHaveBeenCalledTimes(3)
  })
})
