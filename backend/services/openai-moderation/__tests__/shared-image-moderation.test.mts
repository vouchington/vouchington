import { randomBytes } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { write } from '@data-stores/psql'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestImage } from '@voucha/test-helpers/entities/images-insert'
import { getImageById } from '@services/images/get'
import * as imageS3 from '@services/images/s3'
import { deleteFlaggedImage } from '../delete-flagged.mts'
import { upsertImageOpenAIModeration } from '../images.mts'
import * as moderationRequest from '../request.mts'

async function insertSharedImage(userId: string, sha256: Buffer, s3Key: string) {
  const id = await insertTestImage(userId)
  await write(
    `/* sharedModeration:insertSharedImage */ UPDATE images
     SET sha_256 = $2,
         s3_key = $3,
         openai_omni_moderation_results = NULL,
         is_flagged_by_openai_omni_moderation = NULL,
         openai_omni_moderation_created_at = NULL
     WHERE id = $1`,
    [id, sha256, s3Key],
  )
  return id
}

describe('shared image moderation', () => {
  beforeEach(() => {
    vi.spyOn(imageS3, 'getImageModerationUrl').mockResolvedValue('data:image/png;base64,AA==')
  })

  it('reuses a complete verdict from a deleted row and deletes all live siblings', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const sha256 = randomBytes(32)
    const s3Key = `${sha256.toString('hex')}-019b76da-a800-7000-8000-000000000001`
    const deletedId = await insertSharedImage(firstUser.id, sha256, s3Key)
    const liveId = await insertSharedImage(secondUser.id, sha256, s3Key)
    await write(
      `/* sharedModeration:seedVerdict */ UPDATE images
       SET deleted_at = NOW(),
           openai_omni_moderation_results = '[{"flagged":true,"categories":{}}]'::jsonb,
           is_flagged_by_openai_omni_moderation = TRUE,
           openai_omni_moderation_created_at = NOW()
       WHERE id = $1`,
      [deletedId],
    )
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

    await write(
      `/* sharedModeration:seedClean */ UPDATE images
       SET openai_omni_moderation_results = '[{"flagged":false,"categories":{}}]'::jsonb,
           is_flagged_by_openai_omni_moderation = FALSE,
           openai_omni_moderation_created_at = NOW()
       WHERE id = $1`,
      [firstId],
    )
    await write(
      `/* sharedModeration:seedFlagged */ UPDATE images
       SET openai_omni_moderation_results = '[{"flagged":true,"categories":{}}]'::jsonb,
           is_flagged_by_openai_omni_moderation = TRUE,
           openai_omni_moderation_created_at = NOW()
       WHERE id = $1`,
      [secondId],
    )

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

    await write(
      `/* sharedModeration:seedDeletedFlagged */ UPDATE images
       SET deleted_at = NOW(),
           openai_omni_moderation_results = '[{"flagged":true,"categories":{}}]'::jsonb,
           is_flagged_by_openai_omni_moderation = TRUE,
           openai_omni_moderation_created_at = NOW()
       WHERE id = $1`,
      [firstId],
    )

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
    await write(
      `/* sharedModeration:seedPartial */ UPDATE images
       SET openai_omni_moderation_results = '[{"flagged":false,"categories":{}}]'::jsonb,
           is_flagged_by_openai_omni_moderation = FALSE,
           openai_omni_moderation_created_at = NULL
       WHERE id = $1`,
      [partialId],
    )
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
    await write(
      `/* sharedModeration:seedDeletedFlagged */ UPDATE images
       SET deleted_at = NOW(),
           openai_omni_moderation_results = '[{"flagged":true,"categories":{}}]'::jsonb,
           is_flagged_by_openai_omni_moderation = TRUE,
           openai_omni_moderation_created_at = NOW()
       WHERE id = $1`,
      [firstId],
    )
    release.resolve()

    const result = await secondPromise
    expect(result).toMatchObject({ flagged: true })
    expect(await getImageById(secondId)).toBeNull()
  })

  it('enqueues a continuation page when flagged siblings exceed the batch size', async () => {
    const sha256 = randomBytes(32)
    const s3Key = `${sha256.toString('hex')}-019b76da-a800-7000-8000-000000000006`
    const ids: string[] = []
    for (let i = 0; i < 26; i++) {
      const user = await createTestUser()
      ids.push(await insertSharedImage(user.id, sha256, s3Key))
    }
    await write(
      `/* sharedModeration:seedFlaggedFirst */ UPDATE images
       SET openai_omni_moderation_results = '[{"flagged":true,"categories":{}}]'::jsonb,
           is_flagged_by_openai_omni_moderation = TRUE,
           openai_omni_moderation_created_at = NOW()
       WHERE id = $1`,
      [ids[0]],
    )
    const enqueueContinuation = vi.fn().mockResolvedValue(undefined)
    await deleteFlaggedImage(ids[0]!, { enqueueContinuation })
    expect(enqueueContinuation).toHaveBeenCalledOnce()
    expect(enqueueContinuation).toHaveBeenCalledWith(
      expect.objectContaining({ sha256Hex: sha256.toString('hex') }),
    )
  })
})
