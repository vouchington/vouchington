import { describe, expect, it, vi } from 'vitest'
import type { Job } from 'glide-mq'
import { COPYRIGHT_HISTORY_RETENTION_JOB_NAME, DATA_RETENTION_JOB_NAME } from '@queues/psql/config'
import { createPsqlRetentionDispatcher } from '../processors/retention-dispatch.mts'

function job(name: string, data: unknown) {
  return { name, data } as unknown as Job
}

describe('PostgreSQL retention dispatcher', () => {
  it.each([
    [
      DATA_RETENTION_JOB_NAME,
      { continuation: { copyrightFamilies: ['copyrightGuestCapabilities'] } },
    ],
    [COPYRIGHT_HISTORY_RETENTION_JOB_NAME, { family: 'deliveryReplay' }],
    [
      COPYRIGHT_HISTORY_RETENTION_JOB_NAME,
      {
        family: 'repeatReviews',
        cutoff: '2026-01-01T00:00:00.000Z',
        cursor: { id: '00000000-0000-0000-0000-000000000001' },
      },
    ],
  ])('skips daily admission for isolated copyright retention jobs (%s %j)', async (name, data) => {
    const admitPending = vi.fn<() => Promise<void>>()
    const dispatch = createPsqlRetentionDispatcher({
      processRetained: vi.fn<() => Promise<unknown>>(),
      processDefault: async () => ({ copyrightGuestCapabilities: { hasMore: false } }),
      admitPending,
    })
    await dispatch(job(name, data))
    expect(admitPending).not.toHaveBeenCalled()
  })

  it('admits pending work from the daily result', async () => {
    const admitPending = vi.fn<() => Promise<void>>()
    const result = { undoneActivityPubLikes: { hasMore: false } }
    const dispatch = createPsqlRetentionDispatcher({
      processRetained: vi.fn<() => Promise<unknown>>(),
      processDefault: async () => result,
      admitPending,
    })
    await dispatch(job(DATA_RETENTION_JOB_NAME, {}))
    expect(admitPending).toHaveBeenCalledWith(result)
  })
})
