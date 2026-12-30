import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertTestImage } from '@voucha/test-helpers/entities/images-insert'
import {
  resetTestImageToSharedUnmoderated,
  setTestImageModerationRow,
} from '@voucha/test-helpers/entities/image-storage-fixtures'
import { getImageById } from '@services/images/get'
import * as imageS3 from '@services/images/s3'
import { deleteFlaggedImage } from '../delete-flagged.mts'
import { upsertImageOpenAIModeration } from '../images.mts'
import * as moderationRequest from '../request.mts'
import { openaiModerationWorkConfig } from '../work-limits.mts'

async function insertSharedImage(userId: string, sha256: Buffer, s3Key: string) {
  const id = await insertTestImage(userId)
  await resetTestImageToSharedUnmoderated(id, sha256, s3Key)
  return id
}

describe('shared image moderation', () => {
  beforeEach(() => {
    vi.spyOn(imageS3, 'getImageModerationUrl').mockResolvedValue('data:image/png;base64,AA==')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reuses a complete verdict from a deleted row and deletes all live siblings', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const s3Key = `${sha256.toString('hex')}-019b76da-a800-7000-8000-000000000001`
    const deletedId = await insertSharedImage(firstUser.id, sha256, s3Key)
    const liveId = await insertSharedImage(secondUser.id, sha256, s3Key)
    await setTestImageModerationRow(deletedId, {
      results: [{ flagged: true, categories: {} }],
      flagged: true,
      deleted: true,
    })
    const requestSpy = vi.spyOn(moderationRequest, 'createOpenAIModeration')

    const result = await upsertImageOpenAIModeration(liveId)
    expect(result).toMatchObject({ flagged: true, reused: true })
    expect(requestSpy).not.toHaveBeenCalled()
    expect(await getImageById(liveId)).toBeNull()
  })

  it('lets a flagged verdict win over a concurrent clean verdict', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const s3Key = `${sha256.toString('hex')}-019b76da-a800-7000-8000-000000000002`
    const firstId = await insertSharedImage(firstUser.id, sha256, s3Key)
    const secondId = await insertSharedImage(secondUser.id, sha256, s3Key)

    await setTestImageModerationRow(firstId, {
      results: [{ flagged: false, categories: {} }],
      flagged: false,
    })
    await setTestImageModerationRow(secondId, {
      results: [{ flagged: true, categories: {} }],
      flagged: true,
    })

    await deleteFlaggedImage(secondId)
    expect(await getImageById(firstId)).toBeNull()
    expect(await getImageById(secondId)).toBeNull()
  })

  it('finishes deleting remaining siblings when retried after the first record is already deleted', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const s3Key = `${sha256.toString('hex')}-019b76da-a800-7000-8000-000000000003`
    const firstId = await insertSharedImage(firstUser.id, sha256, s3Key)
    const secondId = await insertSharedImage(secondUser.id, sha256, s3Key)

    await setTestImageModerationRow(firstId, {
      results: [{ flagged: true, categories: {} }],
      flagged: true,
      deleted: true,
    })

    await upsertImageOpenAIModeration(firstId)
    expect(await getImageById(secondId)).toBeNull()
  })

  it('does not reuse an incomplete stored verdict missing openai_omni_moderation_created_at', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const s3Key = `${sha256.toString('hex')}-019b76da-a800-7000-8000-000000000004`
    const partialId = await insertSharedImage(firstUser.id, sha256, s3Key)
    const liveId = await insertSharedImage(secondUser.id, sha256, s3Key)
    await setTestImageModerationRow(partialId, {
      results: [{ flagged: false, categories: {} }],
      flagged: false,
      createdAt: null,
    })
    const requestSpy = vi
      .spyOn(moderationRequest, 'createOpenAIModeration')
      .mockResolvedValue([{ flagged: false, categories: {} }] as never)

    const result = await upsertImageOpenAIModeration(liveId)
    expect(requestSpy).toHaveBeenCalledOnce()
    expect(result).toMatchObject({ flagged: false })
    expect(result).not.toHaveProperty('reused')
  })

  it('rejects a clean OpenAI answer when a sibling committed flagged while OpenAI ran', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const s3Key = `${sha256.toString('hex')}-019b76da-a800-7000-8000-000000000005`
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
      results: [{ flagged: true, categories: {} }],
      flagged: true,
      deleted: true,
    })
    release.resolve()

    const result = await secondPromise
    expect(result).toMatchObject({ flagged: true })
    expect(await getImageById(secondId)).toBeNull()
  })

  it('enqueues a continuation page when flagged siblings exceed the batch size', async context => {
    context.onTestFinished(
      overrideDynamicConfigFieldsForTest(openaiModerationWorkConfig, {
        flagged_image_hash_batch_size: 2,
      }),
    )
    const sha256 = randomBytes(32)
    const s3Key = `${sha256.toString('hex')}-019b76da-a800-7000-8000-000000000006`
    const ids: string[] = []
    for (let i = 0; i < 3; i++) {
      const user = await createTestUser()
      ids.push(await insertSharedImage(user.id, sha256, s3Key))
    }
    await setTestImageModerationRow(ids[0]!, {
      results: [{ flagged: true, categories: {} }],
      flagged: true,
    })
    const enqueueContinuation = vi
      .fn<(data: { sha256Hex: string; afterId: string }) => Promise<unknown>>()
      .mockResolvedValue(undefined)
    await deleteFlaggedImage(ids[0]!, { enqueueContinuation })
    expect(enqueueContinuation).toHaveBeenCalledOnce()
    expect(enqueueContinuation).toHaveBeenCalledWith(
      expect.objectContaining({ sha256Hex: sha256.toString('hex') }),
    )
  })
})
