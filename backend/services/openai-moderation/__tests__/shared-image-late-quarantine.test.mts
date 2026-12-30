import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { putS3Object, readS3ObjectText, s3ObjectExists } from '@voucha/test-helpers/aws-emulator-s3'
import {
  insertTestImage,
  registerTestImageStorageObject,
} from '@voucha/test-helpers/entities/images-insert'
import { markTestImageUploadStaged } from '@voucha/test-helpers/entities/image-upload-state'
import {
  imageStorageObjectExists,
  resetTestImageToSharedUnmoderated,
  setTestImageModerationRow,
} from '@voucha/test-helpers/entities/image-storage-fixtures'
import { cleanupStagedUploadSources } from '@services/images/cleanup-staged-upload-source'
import { deleteImageById } from '@services/images/delete'
import { getImageByIdFromPrimary } from '@services/images/get'
import * as imageS3 from '@services/images/s3'
import { upsertImageOpenAIModeration } from '../images.mts'
import { reconcilePendingImageQuarantines } from '../quarantine-reconciliation.mts'
import * as moderationRequest from '../request.mts'

async function insertSharedImage(userId: string, sha256: Buffer, s3Key: string) {
  const id = await insertTestImage(userId)
  await resetTestImageToSharedUnmoderated(id, sha256, s3Key)
  return id
}

describe('late quarantine of a deleted shared image', () => {
  beforeEach(() => {
    vi.spyOn(imageS3, 'getImageModerationUrl').mockResolvedValue('data:image/png;base64,AA==')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('retries a transient late CSAM quarantine copy failure through the reconciler and then retires the source object', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    await putS3Object({ Bucket: process.env.S3_BUCKET_IMAGES!, Key: s3Key, Body: 'retry bytes' })

    const firstId = await insertSharedImage(firstUser.id, sha256, s3Key)
    const secondId = await insertSharedImage(secondUser.id, sha256, s3Key)
    await markTestImageUploadStaged(secondId)
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const realCopy = imageS3.copyImageToQuarantine
    const copySpy = vi
      .spyOn(imageS3, 'copyImageToQuarantine')
      .mockRejectedValueOnce(new Error('transient s3 outage'))
      .mockRejectedValueOnce(new Error('s3 still unavailable'))
      .mockImplementation(realCopy)

    vi.spyOn(moderationRequest, 'createOpenAIModeration').mockImplementationOnce(async () => {
      started.resolve()
      await release.promise
      return [{ flagged: true, categories: { 'sexual/minors': true } }] as never
    })

    const secondPromise = upsertImageOpenAIModeration(secondId).catch((err: unknown) => err)
    await started.promise

    // Delete secondId while firstId is still live so the shared storage object stays active.
    await deleteImageById(secondId)
    release.resolve()

    await expect(secondPromise).resolves.toMatchObject({ message: 'transient s3 outage' })
    const afterFailure = await getImageByIdFromPrimary(secondId, true, {
      includeQuarantinePending: true,
    })
    expect(afterFailure?.quarantine_pending_at).toBeInstanceOf(Date)
    expect(afterFailure?.quarantined_at).toBeNull()

    // Deleting firstId now must NOT retire the storage object while secondId is quarantine-pending.
    await deleteImageById(firstId)
    await expect(s3ObjectExists(process.env.S3_BUCKET_IMAGES!, s3Key)).resolves.toBe(true)
    await expect(imageStorageObjectExists({ s3Key })).resolves.toBe(true)

    const retry = () => reconcilePendingImageQuarantines({ imageIds: [secondId] })
    await expect(retry()).resolves.toEqual({ reconciled: 0 })
    const pending = await getImageByIdFromPrimary(secondId, true, {
      includeQuarantinePending: true,
    })
    expect(pending?.quarantine_pending_at).toBeInstanceOf(Date)
    expect(pending?.quarantined_at).toBeNull()

    const reconciled = await retry()
    expect(reconciled.reconciled).toBe(1)
    expect(copySpy.mock.calls.filter(([arg]) => arg.s3_key === s3Key)).toHaveLength(3)
    await expect(readS3ObjectText(process.env.S3_BUCKET_QUARANTINE!, s3Key)).resolves.toBe(
      'retry bytes',
    )
    const afterRetry = await getImageByIdFromPrimary(secondId, true, {
      includeQuarantinePending: true,
    })
    expect(afterRetry?.quarantined_at).toBeInstanceOf(Date)
    expect(afterRetry?.upload_source_deleted_at).toBeNull()

    expect(await cleanupStagedUploadSources([secondId])).toBe(1)
    await expect(s3ObjectExists(process.env.S3_BUCKET_IMAGES!, s3Key)).resolves.toBe(false)
    await expect(imageStorageObjectExists({ s3Key })).resolves.toBe(false)
  })

  it('keeps a deleted image quarantine-pending when the quarantine bucket is missing', async () => {
    const user = await createTestUser()
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    const imageId = await insertSharedImage(user.id, sha256, s3Key)
    await deleteImageById(imageId)
    await setTestImageModerationRow(imageId, {
      results: [{ flagged: true, categories: { 'sexual/minors': true } }],
      flagged: true,
    })
    const missingBucket = Object.assign(new Error('The specified bucket does not exist'), {
      name: 'NoSuchBucket',
      $metadata: { httpStatusCode: 404 },
    })
    vi.spyOn(imageS3, 'copyImageToQuarantine').mockRejectedValueOnce(missingBucket)

    await expect(upsertImageOpenAIModeration(imageId)).rejects.toThrow(missingBucket)

    const saved = await getImageByIdFromPrimary(imageId, true, { includeQuarantinePending: true })
    expect(saved?.quarantine_pending_at).toBeInstanceOf(Date)
    expect(saved?.quarantined_at).toBeNull()
  })

  it('applies a sibling flagged verdict when a clean result loses the race and deletes both rows', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    const firstId = await insertSharedImage(firstUser.id, sha256, s3Key)
    const secondId = await insertSharedImage(secondUser.id, sha256, s3Key)
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()

    vi.spyOn(moderationRequest, 'createOpenAIModeration').mockImplementationOnce(async () => {
      started.resolve()
      await release.promise
      return [{ flagged: false, categories: {} }] as never
    })

    const secondPromise = upsertImageOpenAIModeration(secondId)
    await started.promise
    await setTestImageModerationRow(firstId, {
      results: [{ flagged: true, categories: { harassment: true } }],
      flagged: true,
    })
    release.resolve()

    const outcome = await secondPromise
    expect(outcome).toMatchObject({ flagged: true })
    const savedFirst = await getImageByIdFromPrimary(firstId, true)
    const savedSecond = await getImageByIdFromPrimary(secondId, true)
    expect(savedFirst?.deleted_at).toBeInstanceOf(Date)
    expect(savedSecond?.deleted_at).toBeInstanceOf(Date)
    expect(savedSecond?.is_flagged_by_openai_omni_moderation).toBe(true)
  })

  it('marks a deleted sibling quarantined when another row already confirmed the same key', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    await putS3Object({ Bucket: process.env.S3_BUCKET_IMAGES!, Key: s3Key, Body: 'already copied' })
    const firstId = await insertSharedImage(firstUser.id, sha256, s3Key)
    const secondId = await insertSharedImage(secondUser.id, sha256, s3Key)
    await setTestImageModerationRow(firstId, {
      results: [{ flagged: true, categories: { 'sexual/minors': true } }],
      flagged: true,
    })
    await upsertImageOpenAIModeration(firstId)
    await deleteImageById(secondId)
    await setTestImageModerationRow(secondId, {
      results: [{ flagged: true, categories: { 'sexual/minors': true } }],
      flagged: true,
    })
    const copySpy = vi.spyOn(imageS3, 'copyImageToQuarantine')

    const result = await upsertImageOpenAIModeration(secondId)
    expect(result).toMatchObject({ skipped: true, reason: 'already_moderated_flagged' })
    expect(copySpy).not.toHaveBeenCalled()
    const saved = await getImageByIdFromPrimary(secondId, true, { includeQuarantinePending: true })
    expect(saved?.quarantined_at).toBeInstanceOf(Date)
    expect(saved?.quarantine_s3_key).toBe(s3Key)
  })
})
