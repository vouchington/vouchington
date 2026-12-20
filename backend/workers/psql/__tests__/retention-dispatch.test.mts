import { describe, expect, it, vi } from 'vitest'
import { OPERATIONAL_TOMBSTONE_FAMILIES } from '@queues/psql/types'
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
    [DATA_RETENTION_JOB_NAME, { continuation: { step: 1 } }],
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
    const admit = vi.fn<() => Promise<void>>()
    const dispatch = createPsqlRetentionDispatcher({
      processRetained: vi.fn<() => Promise<unknown>>(),
      processDefault: async () => ({ copyrightGuestCapabilities: { hasMore: false } }),
      admit,
    })
    await dispatch(job(name, data))
    expect(admit).not.toHaveBeenCalled()
  })

  it('seeds every operational family even if daily cleanup fails', async () => {
    const admit = vi.fn<() => Promise<void>>()
    const failure = new Error('daily cleanup failed')
    const dispatch = createPsqlRetentionDispatcher({
      processRetained: vi.fn<() => Promise<unknown>>(),
      processDefault: async () => {
        throw failure
      },
      admit,
    })
    await expect(dispatch(job(DATA_RETENTION_JOB_NAME, {}))).rejects.toBe(failure)
    expect(admit).toHaveBeenCalledWith([...OPERATIONAL_TOMBSTONE_FAMILIES])
  })
})
