import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DelayedError } from 'glide-mq'
import { getMinUuidv7ForDate } from '@modules/utils'
import { psql as psqlQueue } from '@queues/psql/queues'
import type { MembershipProviderEvidenceRetentionData } from '@queues/psql/types'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import { interceptPostgresTransactionsForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { processMembershipProviderEvidenceRetention } from '../processors/membership-provider-evidence-retention.mts'
import { psql as psqlWorker } from '../workers.mts'

const now = new Date('2000-01-01T00:00:00.000Z')
// The cursor is past either cutoff, so these worker checks never sweep shared fixture rows.
const evidencePage = {
  now: now.toISOString(),
  after: { at: now.toISOString(), id: getMinUuidv7ForDate(now) },
}

describe('psql worker', () => {
  beforeEach(async () => {
    await psqlQueue.obliterate({ force: true })
  })

  afterAll(async () => {
    await psqlWorker.close()
  })

  it('rejects refreshMaterializedView jobs missing viewName', async () => {
    await expect(
      psqlQueue.add(
        'refreshMaterializedView',
        {},
        { attempts: 1, removeOnComplete: true, removeOnFail: true, priority: 10 },
      ),
    ).rejects.toThrow('refreshMaterializedView job requires data.viewName')
  })

  it('rejects unknown jobs', async () => {
    await expect(
      psqlQueue.add(
        'missingJob',
        {},
        { attempts: 1, removeOnComplete: true, removeOnFail: true, priority: 10 },
      ),
    ).rejects.toThrow('Unknown job: missingJob')
  })

  it.each([
    'cleanupRejectedMembershipProviderEvidence',
    'cleanupVerifiedMembershipProviderEvidence',
  ] as const)('dispatches the %s job', async name => {
    await expect(
      psqlQueue.add(name, evidencePage, {
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: true,
        priority: 10,
      }),
    ).resolves.toBeDefined()
  })

  it('defers a serialization conflict with the same evidence page cursor', async () => {
    const restore = interceptPostgresTransactionsForTest(
      transaction =>
        rejectQuery(
          transaction,
          statement => statement.includes('cleanupMembershipProviderEvidence'),
          Object.assign(new Error('serialization failure'), { code: '40001' }),
        ),
      true,
    )
    const job = {
      name: 'cleanupVerifiedMembershipProviderEvidence' as const,
      data: evidencePage,
      updateData: vi
        .fn<(data: MembershipProviderEvidenceRetentionData) => Promise<void>>()
        .mockResolvedValue(undefined),
      moveToDelayed: vi.fn<(at: number) => Promise<never>>(async at => {
        throw new DelayedError(at)
      }),
    }
    await expect(
      processMembershipProviderEvidenceRetention(job).finally(restore),
    ).rejects.toBeInstanceOf(DelayedError)
    expect(job.updateData).toHaveBeenCalledExactlyOnceWith(evidencePage)
    expect(job.moveToDelayed).toHaveBeenCalledExactlyOnceWith(expect.any(Number))
  })
})
