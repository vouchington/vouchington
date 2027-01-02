import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { processUserDeletionPhaseBatch } from '../../users/delete-phases.mts'
import { createTestS3Bucket, putS3Object } from '@voucha/test-helpers/aws-emulator-s3'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  readTestMediaTranscript,
  resetTestMediaTranscript,
} from '@voucha/test-helpers/entities/media-uploads'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'
import * as google from '@modules/model-providers/google-client'
import { imagesWorkConfig } from '../work-limits.mts'
import { createMediaUpload, completeMediaUpload, deleteMediaUpload } from '../media-uploads.mts'
import { processMediaUpload, recoverMediaUploads } from '../process-media-upload.mts'
import * as gcs from '../media-transcript-gcs.mts'
import { write } from '@data-stores/psql'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { createCopyrightRestorationHoldFixture } from '@voucha/test-helpers/copyright-restoration-hold-fixtures'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import { acceptCopyrightNoticeAndImposeRestriction } from '../../copyright-notices/restrictions.mts'
import { processCopyrightActionIntent } from '../../copyright-notices/action-delivery-process.mts'

const MODEL = 'gemini-3.5-flash'
const EMPTY = { candidates: [{ content: { parts: [{ text: '{"segments":[]}' }] } }] }

async function convertedAudio() {
  const owner = await createTestUserDirect()
  const Bucket = await createTestS3Bucket('transcript-limit')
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

function stubDeployed(gemini: typeof google.vertexGeminiClient) {
  vi.stubEnv('ENVIRONMENT', 'staging')
  vi.stubEnv('MEDIA_TRANSCRIPT_MODEL', MODEL)
  return vi.spyOn(google, 'vertexGeminiClient').mockImplementation(gemini)
}

async function due(id: string) {
  await write(
    `/* dueTestMediaTranscript */ UPDATE media_uploads SET next_attempt_at=now() WHERE id=$1`,
    [id],
  )
}

async function convertedFor(ownerId: string, bucket: string) {
  const Body = await readFile(new URL('../fixtures/silent.wav', import.meta.url))
  const { id } = await createMediaUpload(ownerId, {
    content_type: 'audio/wav',
    content_length: Body.length,
  })
  await putS3Object({ Bucket: bucket, Key: `uploads/${id}`, Body, Tagging: 'pending=true' })
  await completeMediaUpload(ownerId, id)
  await processMediaUpload(id)
  return id
}

describe('private media transcript limits', () => {
  useFeatureFlags('privateMediaUploads')
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('stops calling the provider after the paid attempt limit', async () => {
    const { id } = await convertedAudio()
    await resetTestMediaTranscript(id)
    const gemini = stubDeployed(async () => {
      throw new Error('transcript failed')
    })
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_transcript_attempts: 2,
    })
    try {
      await expect(processMediaUpload(id)).rejects.toThrow('transcript failed')
      await due(id)
      await expect(processMediaUpload(id)).rejects.toThrow('transcript failed')
      await due(id)
      await processMediaUpload(id)
      expect(gemini).toHaveBeenCalledTimes(2)
      expect((await readTestMediaTranscript(id))?.transcript_completed_at).toBeNull()
      expect((await readTestMediaTranscript(id))?.next_attempt_at).toBeNull()
      const enqueue = vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)
      enqueue.mockClear()
      await recoverMediaUploads()
      expect(enqueue).not.toHaveBeenCalledWith(id)
    } finally {
      restore()
    }
  })

  it('does not spend a paid attempt when the model is missing', async () => {
    const { id } = await convertedAudio()
    await resetTestMediaTranscript(id)
    vi.stubEnv('ENVIRONMENT', 'staging')
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_transcript_attempts: 1,
    })
    try {
      await expect(processMediaUpload(id)).rejects.toThrow('MEDIA_TRANSCRIPT_MODEL')
      await due(id)
      const gemini = stubDeployed(async () => EMPTY)
      await processMediaUpload(id)
      expect(gemini).toHaveBeenCalledTimes(1)
      expect((await readTestMediaTranscript(id))?.transcript_completed_at).toBeInstanceOf(Date)
    } finally {
      restore()
    }
  })

  it('counts a failed paid attempt toward the person spend cap', async () => {
    const first = await convertedAudio()
    const used = (await readTestMediaTranscript(first.id))?.duration_seconds ?? 0
    expect(used).toBeGreaterThan(0)
    const bucket = process.env.S3_BUCKET_PRIVATE_MEDIA!
    const second = await convertedFor(first.owner.id, bucket)
    await resetTestMediaTranscript(first.id)
    await resetTestMediaTranscript(second)
    await write(
      `/* clearTestTranscriptSpend */ DELETE FROM media_transcript_paid_attempts WHERE user_id=$1`,
      [first.owner.id],
    )
    stubDeployed(async () => {
      throw new Error('transcript failed')
    })
    await expect(processMediaUpload(first.id)).rejects.toThrow('transcript failed')
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_transcript_person_seconds: used,
    })
    try {
      await processMediaUpload(second)
      expect((await readTestMediaTranscript(second))?.transcript_completed_at).toBeNull()
    } finally {
      restore()
    }
  })

  it('counts a paid attempt after the upload is deleted', async () => {
    const first = await convertedAudio()
    const used = (await readTestMediaTranscript(first.id))?.duration_seconds ?? 0
    expect(used).toBeGreaterThan(0)
    await deleteMediaUpload(first.owner.id, first.id)
    await processMediaUpload(first.id)
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_transcript_person_seconds: used,
    })
    try {
      const bucket = process.env.S3_BUCKET_PRIVATE_MEDIA!
      const second = await convertedFor(first.owner.id, bucket)
      expect((await readTestMediaTranscript(second))?.transcript_completed_at).toBeNull()
    } finally {
      restore()
    }
  })

  it('counts an in-progress paid attempt toward the person spend cap', async () => {
    const first = await convertedAudio()
    const used = (await readTestMediaTranscript(first.id))?.duration_seconds ?? 0
    expect(used).toBeGreaterThan(0)
    const bucket = process.env.S3_BUCKET_PRIVATE_MEDIA!
    const second = await convertedFor(first.owner.id, bucket)
    await resetTestMediaTranscript(first.id)
    await resetTestMediaTranscript(second)
    await write(
      `/* clearTestTranscriptSpend */ DELETE FROM media_transcript_paid_attempts WHERE user_id=$1`,
      [first.owner.id],
    )
    let release!: () => void
    const held = new Promise<void>(resolve => {
      release = resolve
    })
    let started!: () => void
    const called = new Promise<void>(resolve => {
      started = resolve
    })
    const gemini = stubDeployed(async () => {
      started()
      await held
      return EMPTY
    })
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_transcript_person_seconds: used,
    })
    const running = processMediaUpload(first.id)
    try {
      await waitForRealGlideEvent(called, 'in-progress transcription call', 1_000)
      expect(gemini).toHaveBeenCalledTimes(1)
      await processMediaUpload(second)
      expect((await readTestMediaTranscript(second))?.transcript_completed_at).toBeNull()
    } finally {
      release()
      await running
      restore()
    }
  })

  it('removes a staged copy when the owner deletes the upload', async () => {
    const { id, owner } = await convertedAudio()
    vi.stubEnv('VERTEX_BATCH_BUCKET', 'transcript-stage')
    const remove = vi.spyOn(gcs, 'removeStagedMediaTranscript').mockResolvedValue(undefined)
    await deleteMediaUpload(owner.id, id)
    await processMediaUpload(id)
    expect(remove).toHaveBeenCalledWith(id)
  })

  it('removes a staged copy when the owner account is deleted', async () => {
    const { id, owner } = await convertedAudio()
    vi.stubEnv('VERTEX_BATCH_BUCKET', 'transcript-stage')
    const remove = vi.spyOn(gcs, 'removeStagedMediaTranscript').mockResolvedValue(undefined)
    const deletion = await deleteUserForTest(owner, owner)
    await processUserDeletionPhaseBatch({
      requestId: deletion.requestId,
      userId: owner.id,
      processingAttemptId: deletion.processingAttemptId,
      phase: 'account-data',
      batchSize: 1,
    })
    await processMediaUpload(id)
    expect(remove).toHaveBeenCalledWith(id)
  })

  it('removes a staged copy when copyright withholding starts', async () => {
    const { id, owner } = await convertedAudio()
    vi.stubEnv('VERTEX_BATCH_BUCKET', 'transcript-stage')
    const remove = vi.spyOn(gcs, 'removeStagedMediaTranscript').mockResolvedValue(undefined)
    const { notice, aggregate, assessment, moderator } =
      await createCopyrightRestorationHoldFixture(1, undefined, id, owner)
    await acceptCopyrightNoticeAndImposeRestriction({
      noticeId: notice.id,
      targetId: aggregate.targets[0]!.id,
      assessmentId: assessment.id,
      imposedAt: new Date('2026-07-01T12:00:00.000Z'),
      imposedById: moderator.id,
    })
    const intent = (await getCopyrightNoticePrivateAggregate(notice.id))!.actionIntents.find(
      row => row.action === 'withhold',
    )!
    expect(await processCopyrightActionIntent(intent.id)).toBe('applied')
    expect((await readTestMediaTranscript(id))?.next_attempt_at).toBeInstanceOf(Date)
    await processMediaUpload(id)
    expect(remove).toHaveBeenCalledWith(id)
    expect((await readTestMediaTranscript(id))?.next_attempt_at).toBeNull()
  })

  it('removes a staged copy after the last paid attempt', async () => {
    const { id } = await convertedAudio()
    await resetTestMediaTranscript(id)
    stubDeployed(async () => {
      throw new Error('transcript failed')
    })
    vi.stubEnv('VERTEX_BATCH_BUCKET', 'transcript-stage')
    const remove = vi.spyOn(gcs, 'removeStagedMediaTranscript').mockResolvedValue(undefined)
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_transcript_attempts: 1,
    })
    try {
      await expect(processMediaUpload(id)).rejects.toThrow('transcript failed')
      expect(remove).toHaveBeenCalledWith(id)
    } finally {
      restore()
    }
  })

  it('deletes an upload that never staged a copy when Vertex is unset', async () => {
    const { id, owner } = await convertedAudio()
    vi.stubEnv('VERTEX_BATCH_BUCKET', 'transcript-stage')
    await deleteMediaUpload(owner.id, id)
    await expect(processMediaUpload(id)).resolves.toBeUndefined()
    expect(await readTestMediaTranscript(id)).toMatchObject({
      transcript_segments: null,
      transcript_completed_at: null,
    })
  })

  it('skips staged-copy removal when Vertex is not configured', async () => {
    await expect(gcs.removeStagedMediaTranscript(crypto.randomUUID())).resolves.toBeUndefined()
  })
})
