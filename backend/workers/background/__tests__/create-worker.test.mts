import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as glideMq from '@data-stores/valkey-glide-mq'
import * as recovery from '@data-stores/valkey-glide-mq/idle-ordering-group'
import * as queueDomainControls from '@services/queue-domain-controls'
import { sentryCaptureExceptionMock } from '@voucha/test-helpers/vitest.setup.sentry-mock'
import { BACKGROUND_HANDLERS } from '../processors/handlers.mts'
import { createBackgroundWorker } from '../workers/create-worker.mts'

// An isolated prefix keeps these workers away from the shared `background` queue's jobs.
function startWorker(
  concurrency?: number,
  prefix = `create_worker_${randomUUID().replaceAll('-', '')}`,
) {
  return createBackgroundWorker({
    handlers: BACKGROUND_HANDLERS,
    domains: ['ses-inbound'],
    prefix,
    ...(concurrency === undefined ? {} : { concurrency }),
  })
}

describe('background worker watchers', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('watches the vote lane from startup until the worker closes', async () => {
    const prefix = randomUUID()
    const stop = vi.fn<() => Promise<void>>().mockResolvedValue()
    const watch = vi.spyOn(recovery, 'watchIdleOrderingGroup').mockReturnValue(stop)
    const worker = startWorker(1, prefix)
    try {
      expect(watch).toHaveBeenCalledExactlyOnceWith('background', 'vote-aggregation', prefix)
      expect(stop).not.toHaveBeenCalled()
    } finally {
      await glideMq.closeAndUnregisterGlideMQInstance(worker)
    }
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it.each([undefined, 1])(
    'closes the pause subscription together with the worker (concurrency %s)',
    async concurrency => {
      const close = vi.fn<() => Promise<void>>().mockResolvedValue()
      vi.spyOn(queueDomainControls, 'watchQueueDomainControls').mockResolvedValue({ close })
      const worker = startWorker(concurrency)

      await glideMq.closeAndUnregisterGlideMQInstance(worker)

      expect(close).toHaveBeenCalledTimes(1)
      expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
    },
  )

  it('reports a failed subscription and still closes the worker', async () => {
    const failure = new Error('subscribe refused')
    vi.spyOn(queueDomainControls, 'watchQueueDomainControls').mockRejectedValue(failure)
    const worker = startWorker()

    await glideMq.closeAndUnregisterGlideMQInstance(worker)

    expect(sentryCaptureExceptionMock).toHaveBeenCalledWith(failure, expect.anything())
  })

  it('wraps a failure that is not an error before reporting it', async () => {
    vi.spyOn(queueDomainControls, 'watchQueueDomainControls').mockRejectedValue('subscribe refused')
    const worker = startWorker()

    await glideMq.closeAndUnregisterGlideMQInstance(worker)

    expect(sentryCaptureExceptionMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Pause watcher failed', cause: 'subscribe refused' }),
      expect.anything(),
    )
  })
})

describe('background worker job limit', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it.each([
    { environment: 'staging', expected: 16 },
    { environment: 'production', expected: 124 },
  ])('runs $expected jobs at once in $environment', async ({ environment, expected }) => {
    vi.stubEnv('ENVIRONMENT', environment)
    const createWorker = vi.spyOn(glideMq, 'createWorker')

    await glideMq.closeAndUnregisterGlideMQInstance(startWorker())

    expect(createWorker.mock.calls[0]?.[2]?.concurrency).toBe(expected)
  })
})
