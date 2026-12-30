import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  insertTestImage,
  registerTestImageStorageObject,
} from '@voucha/test-helpers/entities/images-insert'
import {
  getImageFlaggedHashDeletionCompletedAt,
  resetTestImageToSharedUnmoderated,
  setTestImageModerationRow,
} from '@voucha/test-helpers/entities/image-storage-fixtures'
import { deleteImageById } from '@services/images/delete'
import { getImageByIdFromPrimary } from '@services/images/get'
import * as imageS3 from '@services/images/s3'
import { deleteFlaggedImage } from '../delete-flagged.mts'
import { upsertImageOpenAIModeration } from '../images.mts'
import { reconcilePendingImageQuarantines } from '../quarantine-reconciliation.mts'
import { openaiModerationWorkConfig } from '../work-limits.mts'

async function insertSharedImage(userId: string, sha256: Buffer, s3Key: string) {
  const id = await insertTestImage(userId)
  await resetTestImageToSharedUnmoderated(id, sha256, s3Key)
  return id
}

describe('shared image moderation recovery', () => {
  beforeEach(() => {
    vi.spyOn(imageS3, 'getImageModerationUrl').mockResolvedValue('data:image/png;base64,AA==')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('clears a deleted pending quarantine row when the source object is gone', async context => {
    context.onTestFinished(
      overrideDynamicConfigFieldsForTest(openaiModerationWorkConfig, {
        image_quarantine_batch_size: 1000,
      }),
    )
    const user = await createTestUser()
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    const imageId = await insertSharedImage(user.id, sha256, s3Key)
    await deleteImageById(imageId)
    await setTestImageModerationRow(imageId, {
      results: [{ flagged: true, categories: { 'sexual/minors': true } }],
      flagged: true,
    })
    const transient = new Error('temporary network issue')
    vi.spyOn(imageS3, 'copyImageToQuarantine').mockRejectedValueOnce(transient)
    await expect(upsertImageOpenAIModeration(imageId)).rejects.toThrow(transient)
    const pending = await getImageByIdFromPrimary(imageId, true, { includeQuarantinePending: true })
    expect(pending?.quarantine_pending_at).toBeInstanceOf(Date)

    // Next reconcile sees NoSuchKey and clears pending so the row is not retried forever.
    const onErrorModule = await import('@modules/on-error')
    const onErrorSpy = vi.spyOn(onErrorModule, 'default').mockImplementation(() => {})
    await reconcilePendingImageQuarantines()
    const cleared = await getImageByIdFromPrimary(imageId, true, { includeQuarantinePending: true })
    expect(cleared?.quarantine_pending_at).toBeNull()
    expect(cleared?.quarantined_at).toBeNull()
    expect(onErrorSpy).toHaveBeenCalled()
  })

  it('copies a deleted image to quarantine when only its verdict was saved before a crash', async context => {
    context.onTestFinished(
      overrideDynamicConfigFieldsForTest(openaiModerationWorkConfig, {
        image_quarantine_batch_size: 1000,
      }),
    )
    const user = await createTestUser()
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    const imageId = await insertSharedImage(user.id, sha256, s3Key)
    await deleteImageById(imageId)
    await setTestImageModerationRow(imageId, {
      results: [{ flagged: true, categories: { 'sexual/minors': true } }],
      flagged: true,
    })
    const copySpy = vi.spyOn(imageS3, 'copyImageToQuarantine').mockResolvedValue(undefined as never)

    await reconcilePendingImageQuarantines()

    expect(copySpy).toHaveBeenCalledWith({ s3_key: s3Key })
    const saved = await getImageByIdFromPrimary(imageId, true, { includeQuarantinePending: true })
    expect(saved?.quarantined_at).toBeInstanceOf(Date)
    expect(await getImageFlaggedHashDeletionCompletedAt(imageId)).toBeInstanceOf(Date)
  })

  it('finishes deleting remaining flagged copies after a continuation job fails for good', async context => {
    context.onTestFinished(
      overrideDynamicConfigFieldsForTest(openaiModerationWorkConfig, {
        flagged_image_hash_batch_size: 2,
        image_quarantine_batch_size: 1000,
      }),
    )
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    const ids: string[] = []
    for (let i = 0; i < 3; i++) {
      const user = await createTestUser()
      ids.push(await insertSharedImage(user.id, sha256, s3Key))
    }
    const sorted = ids.toSorted()
    await setTestImageModerationRow(sorted[0]!, {
      results: [{ flagged: true, categories: { harassment: true } }],
      flagged: true,
    })

    // First page deletes 2 rows and fails to enqueue continuation permanently.
    await expect(
      deleteFlaggedImage(sorted[0]!, {
        enqueueContinuation: async () => {
          throw new Error('queue permanently unavailable')
        },
      }),
    ).rejects.toThrow('queue permanently unavailable')
    expect((await getImageByIdFromPrimary(sorted[2]!, true))?.deleted_at).toBeNull()
    expect(await getImageFlaggedHashDeletionCompletedAt(sorted[0]!)).toBeNull()

    await reconcilePendingImageQuarantines()

    expect((await getImageByIdFromPrimary(sorted[2]!, true))?.deleted_at).toBeInstanceOf(Date)
    expect(await getImageFlaggedHashDeletionCompletedAt(sorted[0]!)).toBeInstanceOf(Date)
  })

  it('marks a finished hash one page at a time until the sweep has marked every flagged row', async context => {
    context.onTestFinished(
      overrideDynamicConfigFieldsForTest(openaiModerationWorkConfig, {
        flagged_image_hash_batch_size: 2,
        image_quarantine_batch_size: 1000,
      }),
    )
    const sha256 = randomBytes(32)
    const { s3Key } = await registerTestImageStorageObject(sha256)
    const ids: string[] = []
    for (let i = 0; i < 3; i++) {
      const user = await createTestUser()
      const id = await insertSharedImage(user.id, sha256, s3Key)
      await deleteImageById(id)
      await setTestImageModerationRow(id, {
        results: [{ flagged: true, categories: { harassment: true } }],
        flagged: true,
      })
      ids.push(id)
    }
    const countMarked = async () =>
      (await Promise.all(ids.map(getImageFlaggedHashDeletionCompletedAt))).filter(Boolean).length

    await reconcilePendingImageQuarantines()
    expect(await countMarked()).toBe(2)
    await reconcilePendingImageQuarantines()
    expect(await countMarked()).toBe(3)
  })

  it('finishes later hashes when an earlier one fails, then reports the failure', async context => {
    context.onTestFinished(
      overrideDynamicConfigFieldsForTest(openaiModerationWorkConfig, {
        flagged_image_hash_batch_size: 1,
        image_quarantine_batch_size: 1000,
      }),
    )
    const seedFlagged = async (sha256: Buffer, copies: number) => {
      const { s3Key } = await registerTestImageStorageObject(sha256)
      const ids: string[] = []
      for (let i = 0; i < copies; i++) {
        const user = await createTestUser()
        const id = await insertSharedImage(user.id, sha256, s3Key)
        await setTestImageModerationRow(id, {
          results: [{ flagged: true, categories: { harassment: true } }],
          flagged: true,
        })
        ids.push(id)
      }
      return ids
    }
    const failingHash = randomBytes(32)
    await seedFlagged(failingHash, 2)
    const [laterId] = await seedFlagged(randomBytes(32), 1)
    const failure = new Error('queue unavailable')

    await expect(
      reconcilePendingImageQuarantines({
        enqueueContinuation: async ({ sha256Hex }) => {
          if (sha256Hex === failingHash.toString('hex')) throw failure
        },
      }),
    ).rejects.toMatchObject({ errors: expect.arrayContaining([failure]) })

    expect((await getImageByIdFromPrimary(laterId!, true))?.deleted_at).toBeInstanceOf(Date)
    expect(await getImageFlaggedHashDeletionCompletedAt(laterId!)).toBeInstanceOf(Date)
  })
})
