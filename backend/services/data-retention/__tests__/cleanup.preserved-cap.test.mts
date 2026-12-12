import { expireTestMembershipsThrough } from '@voucha/test-helpers/entities/membership-expiry'
import { describe, expect, it } from 'vitest'
import {
  createTestUserDirect,
  createRandomString,
  insertTestTopic,
  getTestTopicCreatedById,
  createTestSku,
  createTestRetentionWindow,
  softDeleteUserAt,
  getTestUserRaw,
  getTestMembershipGrant,
} from '@voucha/test-helpers'
import { grantMembership } from '../../memberships/index.mts'
import { runDataRetentionCleanup } from '../cleanup.mts'

describe('retained grant purge budget', () => {
  it('terminalizes capped grant pages before deleting the live user parent', async () => {
    const admin = await createTestUserDirect()
    const user = await createTestUserDirect()
    const sku = await createTestSku({ plan: 'plus' })
    const first = await grantMembership(admin.id, user.id, 'plus', sku.id, 30)
    const cutoff = new Date(Date.now() + 31 * 86_400_000)
    await expireTestMembershipsThrough(user.id, cutoff)
    const second = await grantMembership(admin.id, user.id, 'plus', sku.id, 30)
    const window = createTestRetentionWindow()
    await softDeleteUserAt(user.id, window.firstEligibleDate)
    const options = { ...window, batchSize: 1, maxBatches: 1 }
    await expect(
      runDataRetentionCleanup(
        { batchSize: 500, maxBatches: 1 },
        { families: ['softDeletedUsers'], softDeletedUsers: options },
      ).then(result => result.softDeletedUsers),
    ).resolves.toEqual({ deleted: 0, hasMore: true })
    expect(await getTestUserRaw(user.id)).not.toBeNull()
    const grants = await Promise.all(
      [first, second].map(grant => getTestMembershipGrant(grant.grantId)),
    )
    expect(grants.filter(grant => grant?.revoked_at)).toHaveLength(1)
    // One grant remains, followed by one page for each of the two membership projections.
    await runDataRetentionCleanup(
      { batchSize: 500, maxBatches: 1 },
      { families: ['softDeletedUsers'], softDeletedUsers: options },
    ).then(result => result.softDeletedUsers)
    await runDataRetentionCleanup(
      { batchSize: 500, maxBatches: 1 },
      { families: ['softDeletedUsers'], softDeletedUsers: options },
    ).then(result => result.softDeletedUsers)
    await runDataRetentionCleanup(
      { batchSize: 500, maxBatches: 1 },
      { families: ['softDeletedUsers'], softDeletedUsers: options },
    ).then(result => result.softDeletedUsers)
    await expect(
      runDataRetentionCleanup(
        { batchSize: 500, maxBatches: 1 },
        { families: ['softDeletedUsers'], softDeletedUsers: options },
      ).then(result => result.softDeletedUsers),
    ).resolves.toEqual({ deleted: 1, hasMore: true })
    expect(await getTestUserRaw(user.id)).toBeNull()
    const settled = await Promise.all(
      [first, second].map(grant => getTestMembershipGrant(grant.grantId)),
    )
    expect(settled.every(grant => grant?.revoked_at)).toBe(true)
    expect(settled[0]?.source_expired_at).toBeInstanceOf(Date)
    expect(settled[1]?.source_cancelled_at).toBeInstanceOf(Date)
  })
  it('shares one row across topics and grants, without consuming empty earlier phases', async () => {
    const admin = await createTestUserDirect()
    const user = await createTestUserDirect()
    const sku = await createTestSku({ plan: 'plus' })
    const grant = await grantMembership(admin.id, user.id, 'plus', sku.id, 30)
    const slug = createRandomString(12).toLowerCase()
    const topic = await insertTestTopic({ name: slug, slug, createdById: user.id })
    const window = createTestRetentionWindow()
    await softDeleteUserAt(user.id, window.firstEligibleDate)
    const options = { ...window, batchSize: 1, maxBatches: 1 }
    await expect(
      runDataRetentionCleanup(
        { batchSize: 500, maxBatches: 1 },
        { families: ['softDeletedUsers'], softDeletedUsers: options },
      ).then(result => result.softDeletedUsers),
    ).resolves.toEqual({ deleted: 0, hasMore: true })
    expect(await getTestTopicCreatedById(topic)).not.toBe(user.id)
    expect((await getTestMembershipGrant(grant.grantId))?.revoked_at).toBeNull()
    await expect(
      runDataRetentionCleanup(
        { batchSize: 500, maxBatches: 1 },
        { families: ['softDeletedUsers'], softDeletedUsers: options },
      ).then(result => result.softDeletedUsers),
    ).resolves.toEqual({ deleted: 0, hasMore: true })
    expect((await getTestMembershipGrant(grant.grantId))?.revoked_at).not.toBeNull()
    expect(await getTestUserRaw(user.id)).not.toBeNull()
    await runDataRetentionCleanup(
      { batchSize: 500, maxBatches: 1 },
      { families: ['softDeletedUsers'], softDeletedUsers: options },
    ).then(result => result.softDeletedUsers)
    await runDataRetentionCleanup(
      { batchSize: 500, maxBatches: 1 },
      { families: ['softDeletedUsers'], softDeletedUsers: options },
    ).then(result => result.softDeletedUsers)
    expect(await getTestUserRaw(user.id)).toBeNull()
  })
})
