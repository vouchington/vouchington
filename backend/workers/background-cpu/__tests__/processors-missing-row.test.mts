import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { describe, expect, it } from 'vitest'
import { ReplicaRowMissingError } from '@modules/queue-errors/replica-row-missing'
import type { BackgroundCpuDomain } from '@queues/background-cpu/config'
import { createBackgroundCpuProcessor } from '../processors.mts'

describe('the background-cpu processor', () => {
  it('fails a job whose row is missing until its last attempt, which ends quietly', async () => {
    const domain = `test-${randomUUID()}` as BackgroundCpuDomain
    const name = `${domain}.work`
    const process = createBackgroundCpuProcessor(
      new Map([
        [
          name,
          {
            job: { name, domain, deferral: 'job' as const, options: {} },
            handle: () => Promise.reject(new ReplicaRowMissingError('post', 'post-id')),
          },
        ],
      ]),
    )
    const attempt = (attemptsMade: number) =>
      process({ name, attemptsMade, opts: { attempts: 3 } } as Job)

    await expect(attempt(0)).rejects.toBeInstanceOf(ReplicaRowMissingError)
    await expect(attempt(2)).resolves.toBeNull()
  })
})
