import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { processUserDeletionPhaseBatch } from '../../users/delete-phases.mts'
import { createTestS3Bucket, putS3Object } from '@voucha/test-helpers/aws-emulator-s3'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  deleteTestPaidAttempts,
  insertExpiredTestPaidAttempts,
  readTestMediaTranscript,
  readTestPaidAttemptIds,
  readTestPaidAttempts,
  readTestPaidAttemptsByIds,
  readTestTranscriptOverallSpend,
} from '@voucha/test-helpers/entities/media-uploads'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'
import { imagesWorkConfig } from '../work-limits.mts'
import { createMediaUpload, completeMediaUpload } from '../media-uploads.mts'
import { processMediaUpload, recoverMediaUploads } from '../process-media-upload.mts'

async function convertedAudio() {
  const owner = await createTestUserDirect()
  const Bucket = await createTestS3Bucket('transcript-retention')
  vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', Bucket)
  vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)
  const Body = await readFile(new URL('../fixtures/silent.wav', import.meta.url))
  const { id } = await createMediaUpload(owner.id, {
    content_type: 'audio/wav',
    content_length: Body.length,
  })
  await putS3Object({ Bucket, Key: `uploads/${id}`, Body, Tagging: 'pending=true' })
  await completeMediaUpload(owner.id, id)
  await processMediaUpload(id)
  return { id, owner }
}

describe('private media transcript retention', () => {
  useFeatureFlags('privateMediaUploads')
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('clears the owner on paid attempts when the account is deleted and still counts them overall', async () => {
    const first = await convertedAudio()
    const used = (await readTestMediaTranscript(first.id))?.duration_seconds ?? 0
    expect(used).toBeGreaterThan(0)
    const before = await readTestPaidAttempts(first.owner.id)
    expect(before.length).toBeGreaterThan(0)
    const deletion = await deleteUserForTest(first.owner, first.owner)
    for (let batch = 0; batch < 20; batch += 1) {
      const result = await processUserDeletionPhaseBatch({
        requestId: deletion.requestId,
        userId: first.owner.id,
        processingAttemptId: deletion.processingAttemptId,
        phase: 'account-data',
        batchSize: 10,
      })
      if (!result.hasMore) break
    }
    const after = await readTestPaidAttemptsByIds(before.map(row => row.id))
    expect(after).toEqual(
      before.map(row => ({ user_id: null, duration_seconds: row.duration_seconds })),
    )
    const clearedDuration = before.reduce((sum, row) => sum + row.duration_seconds, 0)
    expect(clearedDuration).toBeGreaterThan(0)
    const overallUsed = await readTestTranscriptOverallSpend()
    expect(overallUsed).toBeGreaterThanOrEqual(clearedDuration)
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_transcript_overall_seconds: overallUsed + used - clearedDuration,
    })
    try {
      const second = await convertedAudio()
      expect((await readTestMediaTranscript(second.id))?.duration_seconds).toBe(used)
      expect((await readTestMediaTranscript(second.id))?.transcript_completed_at).toBeNull()
    } finally {
      restore()
    }
  })

  it('deletes more than one batch of expired paid attempts in one recovery run', async () => {
    const owner = await createTestUserDirect()
    const ids = await insertExpiredTestPaidAttempts(owner.id, 5)
    expect(ids).toHaveLength(5)
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      cleanup_batch_size: 2,
    })
    try {
      await recoverMediaUploads()
      expect(await readTestPaidAttemptIds(ids)).toEqual([])
    } finally {
      restore()
      await deleteTestPaidAttempts(ids)
    }
  })
})
