import { write } from '@data-stores/psql'
import { backgroundCpu } from '@queues/background-cpu/queues'
import { createTestUserDirect, readAllQueueJobs } from '@voucha/test-helpers'
import { insertTestMediaUpload } from '@voucha/test-helpers/entities/media-uploads'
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
  it.each([
    ['other', randomUUID()],
    ['private', '-'.repeat(36)],
  ])('rejects invalid bucket or upload %s %s', async (bucket, upload) => {
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', 'private')
    const body = JSON.stringify({
      source: 'aws.mediaconvert',
      'detail-type': 'MediaConvert Job State Change',
      detail: {
        status: 'ERROR',
        jobId: 'job',
        userMetadata: { upload, bucket },
      },
    })
    await expect(
      handleMediaEvent({ body, messageId: 'event', receiptHandle: 'receipt' }),
    ).rejects.toThrow('Invalid conversion event')
  })
  async function consumeCompletion(upload: string) {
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
          userMetadata: { upload, bucket: 'private' },
        },
      }),
    )
    const consumer = await loadMediaEventsSqs()
    if (!consumer) throw new Error('Missing consumer')
    onTestFinished(() => consumer.close())
    await waitForEmitterEvent(consumer, 'message-deleted')
    expect(await countTestSqsMessages(queue)).toBe(0)
  }

  it('acknowledges a late event after erasure', async () => {
    const id = randomUUID()
    await consumeCompletion(id)
    expect(await readAllQueueJobs(backgroundCpu)).not.toContainEqual(
      expect.objectContaining({ name: 'content-analysis.private-media', data: { id } }),
    )
  })

  it('recovers the missing job ID and dispatches reconciliation', async () => {
    const upload = await insertTestMediaUpload((await createTestUserDirect()).id)
    await write(
      `/* claimWithoutJobId */ UPDATE media_uploads SET status='processing',submitted_at=now(),sha256=$2 WHERE id=$1`,
      [upload, Buffer.alloc(32)],
    )
    await consumeCompletion(upload)
    const result = await write(
      `/* recoveredJob */ SELECT conversion_job_id FROM media_uploads WHERE id=$1`,
      [upload],
    )
    expect(result.rows).toEqual([{ conversion_job_id: 'job' }])
    expect(await readAllQueueJobs(backgroundCpu)).toContainEqual(
      expect.objectContaining({ name: 'content-analysis.private-media', data: { id: upload } }),
    )
  })
})
