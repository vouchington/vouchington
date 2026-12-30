import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { putS3Object, readS3ObjectText } from '@voucha/test-helpers/aws-emulator-s3'
import {
  insertTestImage,
  registerTestImageStorageObject,
} from '@voucha/test-helpers/entities/images-insert'
import {
  resetTestImageToSharedUnmoderated,
  setTestImageModerationRow,
} from '@voucha/test-helpers/entities/image-storage-fixtures'
import { setTestImageHashWhileProcessing } from '@voucha/test-helpers/entities/image-upload-state'
import { insertOwnedUploadCleanupCluster } from '@voucha/test-helpers/image-upload-cleanup'
import { cleanupStagedUploadSources } from '@services/images/cleanup-staged-upload-source'
import { getImageById, getImageByIdFromPrimary } from '@services/images/get'
import * as imageS3 from '@services/images/s3'
import { markImageUploadFailed } from '@services/images/upload-state'
import { listPendingImageQuarantinePage, quarantineFlaggedPage } from '../quarantine-page.mts'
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

  it('confirms the other keys when one copy fails, and leaves the failed row pending and undeleted', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const hashA = randomBytes(32)
    const hashB = randomBytes(32)
    const { s3Key: keyA } = await registerTestImageStorageObject(hashA)
    const { s3Key: keyB } = await registerTestImageStorageObject(hashB)
    await putS3Object({ Bucket: process.env.S3_BUCKET_IMAGES!, Key: keyA, Body: 'ok bytes' })
    const idA = await insertSharedImage(firstUser.id, hashA, keyA)
    const idB = await insertSharedImage(secondUser.id, hashB, keyB)

    const settled = await quarantineFlaggedPage([
      { id: idB, s3_key: keyB, quarantined_at: null },
      { id: idA, s3_key: keyA, quarantined_at: null },
    ])
    expect([...settled]).toEqual([idA])

    await expect(readS3ObjectText(process.env.S3_BUCKET_QUARANTINE!, keyA)).resolves.toBe(
      'ok bytes',
    )
    const savedA = await getImageByIdFromPrimary(idA, true, { includeQuarantinePending: true })
    expect(savedA?.quarantined_at).toBeInstanceOf(Date)
    expect(savedA?.quarantine_s3_key).toBe(keyA)
    const savedB = await getImageByIdFromPrimary(idB, true, { includeQuarantinePending: true })
    expect(savedB?.quarantine_pending_at).toBeInstanceOf(Date)
    expect(savedB?.quarantined_at).toBeNull()
    expect(savedB?.deleted_at).toBeNull()

    const pending = await listPendingImageQuarantinePage({ imageIds: [idA, idB] })
    expect(pending).toEqual([{ id: idB }])
  })

  it('quarantines and deletes a flagged file when an older failed upload of it has no stored file left', async () => {
    const [firstUser, secondUser] = await Promise.all([createTestUser(), createTestUser()])
    const sha256 = randomBytes(32)
    const [failedId] = await insertOwnedUploadCleanupCluster(firstUser.id, 1, new Date())
    if (!failedId) throw new Error('Missing failed upload fixture')
    const failedKey = await setTestImageHashWhileProcessing(failedId, sha256)
    await markImageUploadFailed(failedId, 'Upload failed after hashing')
    expect(await cleanupStagedUploadSources([failedId])).toBe(1)

    const { s3Key: liveKey } = await registerTestImageStorageObject(sha256)
    expect(liveKey).not.toBe(failedKey)
    await putS3Object({ Bucket: process.env.S3_BUCKET_IMAGES!, Key: liveKey, Body: 'live bytes' })
    const liveId = await insertSharedImage(secondUser.id, sha256, liveKey)
    await setTestImageModerationRow(liveId, {
      results: [{ flagged: true, categories: { 'sexual/minors': true } }],
      flagged: true,
    })

    await expect(deleteFlaggedImage(liveId)).resolves.toBe(true)

    await expect(readS3ObjectText(process.env.S3_BUCKET_QUARANTINE!, liveKey)).resolves.toBe(
      'live bytes',
    )
    const options = { includeQuarantinePending: true }
    const live = await getImageByIdFromPrimary(liveId, true, options)
    expect(live?.quarantined_at).toBeInstanceOf(Date)
    expect(live?.deleted_at).toBeInstanceOf(Date)
    const failed = await getImageByIdFromPrimary(failedId, true, options)
    expect(failed?.quarantined_at).toBeNull()
    expect(failed?.deleted_at).toBeInstanceOf(Date)
  })
})
