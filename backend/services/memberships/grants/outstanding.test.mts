import { describe, expect, it } from 'vitest'
import {
  createTestSku,
  createTestUser,
  getTestGrantQueue,
  updateTestMembershipExpiresAt,
  withTransactionOptions,
} from '@voucha/test-helpers'
import { expireTestMembershipsThrough } from '@voucha/test-helpers/entities/membership-expiry'
import { grantMembership } from '../create.mts'
import { getOutstandingMembershipGrantIds } from './outstanding.mts'
import { revokeMembershipGrant } from './revoke.mts'

describe('getOutstandingMembershipGrantIds', () => {
  it('returns only non-revoked, unexpired grants for the user in ascending id order', async () => {
    const [admin, recipient, otherRecipient] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
    ])
    const sku = await createTestSku({ plan: 'plus' })

    const expiredGrant = await grantMembership(admin.id, recipient.id, 'plus', sku.id, 30)
    const [expiredGrantId] = (await getTestGrantQueue(recipient.id)).grant_ids
    await updateTestMembershipExpiresAt(expiredGrant.id, new Date(Date.now() - 60_000))
    await expireTestMembershipsThrough(recipient.id, new Date())

    const seen = new Set<string>([expiredGrantId!])
    const nextGrantId = async () => {
      const queue = await getTestGrantQueue(recipient.id)
      const created = queue.grant_ids.find(id => !seen.has(id))
      expect(created).toBeDefined()
      seen.add(created!)
      return created!
    }

    await grantMembership(admin.id, recipient.id, 'plus', sku.id, 30)
    const firstLiveGrantId = await nextGrantId()
    await grantMembership(admin.id, otherRecipient.id, 'plus', sku.id, 30)
    await grantMembership(admin.id, recipient.id, 'plus', sku.id, 30)
    const revokedGrantId = await nextGrantId()
    await grantMembership(admin.id, recipient.id, 'plus', sku.id, 30)
    const secondLiveGrantId = await nextGrantId()

    await revokeMembershipGrant(admin.id, revokedGrantId, 'Exclude revoked grant')

    const outstanding = await withTransactionOptions({}, query =>
      getOutstandingMembershipGrantIds(recipient.id, query),
    )

    expect(outstanding).toEqual([firstLiveGrantId, secondLiveGrantId].toSorted())
    expect(outstanding).not.toContain(expiredGrantId)
    expect(outstanding).not.toContain(revokedGrantId)
  })
})
