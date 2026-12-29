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
import { getImageById, getImageByIdFromPrimary } from '@services/images/get'
import * as imageS3 from '@services/images/s3'
import { deleteFlaggedImage } from '../delete-flagged.mts'
import { applyImageOpenAIModerationResults } from '../image-moderation-queries.mts'
import { upsertImageOpenAIModeration } from '../images.mts'
import * as moderationRequest from '../request.mts'
import * as terminalState from '../terminal-image-state.mts'

async function insertSharedImage(userId: string, sha256: Buffer, s3Key: string) {
  const id = await insertTestImage(userId)
  await resetTestImageToSharedUnmoderated(id, sha256, s3Key)
  return id
}

describe('shared image quarantine and verdict races', () => {
  beforeEach(() => {
    vi.spyOn(imageS3, 'getImageModerationUrl').mockResolvedValue('data:image/png;base64,AA==')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('quarantines before deleting when a non-CSAM flagged row runs while a sibling has sexual/minors', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    await putS3Object({ Bucket: process.env.S3_BUCKET_IMAGES!, Key: s3Key, Body: 'evidence bytes' })

    const csamId = await insertSharedImage(firstUser.id, sha256, s3Key)
    const harassmentId = await insertSharedImage(secondUser.id, sha256, s3Key)

    await setTestImageModerationRow(csamId, {
      results: [{ flagged: true, categories: { 'sexual/minors': true } }],
      flagged: true,
    })
    await setTestImageModerationRow(harassmentId, {
      results: [{ flagged: true, categories: { harassment: true } }],
      flagged: true,
    })

    await deleteFlaggedImage(harassmentId)

    await expect(readS3ObjectText(process.env.S3_BUCKET_QUARANTINE!, s3Key)).resolves.toBe(
      'evidence bytes',
    )
    expect(await getImageById(csamId)).toBeNull()
    expect(await getImageById(harassmentId)).toBeNull()
  })

  it('stores a late CSAM flagged result on an already-deleted sibling and reports when source is gone', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    await putS3Object({ Bucket: process.env.S3_BUCKET_IMAGES!, Key: s3Key, Body: 'temp bytes' })

    const firstId = await insertSharedImage(firstUser.id, sha256, s3Key)
    const secondId = await insertSharedImage(secondUser.id, sha256, s3Key)
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const onErrorModule = await import('@modules/on-error')
    const onErrorSpy = vi.spyOn(onErrorModule, 'default').mockImplementation(() => {})

    vi.spyOn(moderationRequest, 'createOpenAIModeration').mockImplementationOnce(async () => {
      started.resolve()
      await release.promise
      return [{ flagged: true, categories: { 'sexual/minors': true } }] as never
    })

    const secondPromise = upsertImageOpenAIModeration(secondId)
    await started.promise

    await setTestImageModerationRow(firstId, {
      results: [{ flagged: true, categories: { harassment: true } }],
      flagged: true,
    })
    await deleteFlaggedImage(firstId)
    release.resolve()

    const result = await secondPromise
    expect(result).toMatchObject({ flagged: true })
    const saved = await getImageByIdFromPrimary(secondId, true, { includeQuarantinePending: true })
    expect(saved?.deleted_at).toBeInstanceOf(Date)
    expect(saved?.quarantine_pending_at).toBeNull()
    expect(saved?.is_flagged_by_openai_omni_moderation).toBe(true)
    expect(saved?.openai_omni_moderation_results).toEqual([
      { flagged: true, categories: { 'sexual/minors': true } },
    ])
    expect(onErrorSpy).toHaveBeenCalled()
  })

  it('retries a transient late CSAM quarantine copy failure and then retires the source object', async () => {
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

    const retryResult = await upsertImageOpenAIModeration(secondId)
    expect(retryResult).toMatchObject({ skipped: true, reason: 'already_moderated_flagged' })
    expect(copySpy).toHaveBeenCalledTimes(2)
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

  it('refuses a late clean result when the same row is already flagged and does not publish ready=true', async () => {
    const user = await createTestUser()
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    const imageId = await insertSharedImage(user.id, sha256, s3Key)
    await setTestImageModerationRow(imageId, {
      results: [{ flagged: true, categories: { harassment: true } }],
      flagged: true,
    })
    const publishSpy = vi.spyOn(terminalState, 'publishTerminalImageState')

    const applied = await applyImageOpenAIModerationResults(
      imageId,
      [{ flagged: false, categories: {} }],
      false,
    )
    expect(applied).toBe(false)
    const current = await getImageByIdFromPrimary(imageId, true)
    expect(current?.is_flagged_by_openai_omni_moderation).toBe(true)
    expect(publishSpy).not.toHaveBeenCalledWith(imageId, false)
  })
})
