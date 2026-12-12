import { describe, expect, it } from 'vitest'
import {
  createTestSku,
  createTestUser,
  updateTestMembershipExpiresAt,
  withTransactionOptions,
} from '@voucha/test-helpers'
import { expireTestMembershipsThrough } from '@voucha/test-helpers/entities/membership-expiry'
import { grantMembership } from '../create.mts'
import { getOutstandingMembershipGrantIds } from './outstanding.mts'
import { revokeMembershipGrant } from './revoke.mts'

describe('getOutstandingMembershipGrantIds', () => {
  it('returns only non-revoked, unexpired grants for the user', async () => {
    const [admin, recipient, otherRecipient] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
    ])
    const sku = await createTestSku({ plan: 'plus' })

    const expiredGrant = await grantMembership(admin.id, recipient.id, 'plus', sku.id, 30)
    await updateTestMembershipExpiresAt(expiredGrant.id, new Date(Date.now() - 60_000))
    await expireTestMembershipsThrough(recipient.id, new Date())

    await grantMembership(admin.id, otherRecipient.id, 'plus', sku.id, 30)
    const revoked = await grantMembership(admin.id, recipient.id, 'plus', sku.id, 30)
    await revokeMembershipGrant(admin.id, revoked.grantId, 'Exclude revoked grant')
    const live = await grantMembership(admin.id, recipient.id, 'plus', sku.id, 30)

    const outstanding = await withTransactionOptions({}, query =>
      getOutstandingMembershipGrantIds(recipient.id, query),
    )

    expect(outstanding).toEqual([live.grantId])
  })
})
