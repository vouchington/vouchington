import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  countTestSqsMessages,
  sendTestSqsMessage,
  useTestSqsQueue,
} from '@voucha/test-helpers/aws-emulator-sqs'
import { waitForEmitterEvent } from '../../test-helpers/real-glide-terminal-deadline.mts'
import { loadMediaEventsSqs, handleMediaEvent } from './workers.mts'

describe('MediaConvert notifications', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('leaves the consumer disabled without an event queue', async () => {
    vi.stubEnv('MEDIA_EVENTS_SQS_QUEUE_URL', undefined)
    expect(await loadMediaEventsSqs()).toBeNull()
  })
  it('rejects a notification from another bucket', async () => {
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', 'private')
    const body = JSON.stringify({
      source: 'aws.mediaconvert',
      'detail-type': 'MediaConvert Job State Change',
      detail: {
        status: 'ERROR',
        jobId: 'job',
        userMetadata: { upload: randomUUID(), bucket: 'other' },
      },
    })
    await expect(
      handleMediaEvent({ body, messageId: 'event', receiptHandle: 'receipt' }),
    ).rejects.toThrow('Invalid conversion event')
  })
  it('acknowledges a late event after erasure', async () => {
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', 'private')
    const queue = await useTestSqsQueue('MEDIA_EVENTS_SQS_QUEUE_URL', 'media-events-sqs')
    await sendTestSqsMessage(
      queue,
      JSON.stringify({
        source: 'aws.mediaconvert',
        'detail-type': 'MediaConvert Job State Change',
        detail: {
          status: 'COMPLETE',
          jobId: 'job',
          userMetadata: { upload: randomUUID(), bucket: 'private' },
        },
      }),
    )
    const consumer = await loadMediaEventsSqs()
    if (!consumer) throw new Error('Missing consumer')
    onTestFinished(() => consumer.close())
    await waitForEmitterEvent(consumer, 'message-deleted')
    expect(await countTestSqsMessages(queue)).toBe(0)
  })
})
