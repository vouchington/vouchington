import { describe, expect, it } from 'vitest'
import { memberships } from '@queues/memberships/queues'
import { createTestAppleRecoveryNotification } from '@voucha/test-helpers/apple-recovery-fixtures'
import { findRecoverableAppleNotificationJobs } from './notification-recovery.mts'

describe('Apple notification recovery', () => {
  it('finds bounded owned durable notification work after queue loss', async () => {
    const neighbor = await createTestAppleRecoveryNotification()
    const owned = await createTestAppleRecoveryNotification()
    const secondOwned = await createTestAppleRecoveryNotification('second-transaction-id')

    const recoverable = await findRecoverableAppleNotificationJobs({
      evidenceIds: [owned.evidenceId, secondOwned.evidenceId],
      batchSize: 1,
    })

    expect(recoverable.notifications).toEqual([
      {
        evidenceId: owned.evidenceId,
        providerLineageId: 'original-transaction-id',
        environment: 'test',
      },
    ])
    expect(recoverable.hasMore).toBe(true)
    if (!recoverable.nextCursor || !recoverable.through) throw new Error('Expected a second page')
    const next = await findRecoverableAppleNotificationJobs({
      evidenceIds: [owned.evidenceId, secondOwned.evidenceId],
      after: recoverable.nextCursor,
      through: recoverable.through,
      batchSize: 1,
    })
    expect(next.hasMore).toBe(false)
    expect(next.notifications).toEqual([
      {
        evidenceId: secondOwned.evidenceId,
        providerLineageId: 'second-transaction-id',
        environment: 'test',
      },
    ])
    await expect(
      findRecoverableAppleNotificationJobs({ evidenceIds: [], batchSize: 1 }),
    ).resolves.toMatchObject({ notifications: [], hasMore: false, nextCursor: null, inspected: 0 })
    await expect(memberships.getJob(neighbor.jobId)).resolves.toBeNull()
  })
})
