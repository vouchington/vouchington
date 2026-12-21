import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { sentryCaptureExceptionMock } from '../../../test-helpers/vitest.setup.sentry-mock.mts'
import { workerQueueCommandClient } from '../glide-mq-shared-client.mts'
import { watchIdleOrderingGroup } from '../idle-ordering-group.mts'

describe('idle ordering group watcher', () => {
  it('reports a failed Valkey check and settles shutdown', async () => {
    const prefix = randomUUID()
    const key = `${prefix}:{background}:groupq:vote-aggregation`
    try {
      await workerQueueCommandClient.set(key, 'wrong-type')
      const stop = watchIdleOrderingGroup('background', 'vote-aggregation', prefix)
      await stop()
      expect(sentryCaptureExceptionMock).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('WRONGTYPE') }),
        expect.anything(),
      )
    } finally {
      await workerQueueCommandClient.unlink([key])
    }
  })
})
