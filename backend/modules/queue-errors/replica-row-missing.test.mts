import { describe, expect, it } from 'vitest'
import { ReplicaRowMissingError, settleMissingReplicaRow } from './replica-row-missing.mts'

const missing = new ReplicaRowMissingError('post', 'post-id')
const throwMissing = () => Promise.reject(missing)

describe('settleMissingReplicaRow', () => {
  it('fails an attempt that has retries left, so the queue waits for the replica', async () => {
    const job = { attemptsMade: 1, opts: { attempts: 3 } }
    await expect(settleMissingReplicaRow(job, throwMissing)).rejects.toBe(missing)
  })

  it('ends the job without an error when the row is still missing on the last attempt', async () => {
    const job = { attemptsMade: 2, opts: { attempts: 3 } }
    await expect(settleMissingReplicaRow(job, throwMissing)).resolves.toBeNull()
  })

  it('keeps every other failure, even on the last attempt', async () => {
    const failure = new Error('provider down')
    const job = { attemptsMade: 0, opts: {} }
    await expect(settleMissingReplicaRow(job, () => Promise.reject(failure))).rejects.toBe(failure)
  })
})
