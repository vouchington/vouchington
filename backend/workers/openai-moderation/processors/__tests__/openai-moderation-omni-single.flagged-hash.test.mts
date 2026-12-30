import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  OPENAI_MODERATION_DELETE_FLAGGED_HASH_JOB,
  type DeleteFlaggedImageHashData,
} from '@queues/background/enqueues/openai-moderation-jobs'
import { openaiModerationWorkConfig } from '@services/openai-moderation/work-limits'
import { createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  insertTestImage,
  registerTestImageStorageObject,
} from '@voucha/test-helpers/entities/images-insert'
import {
  resetTestImageToSharedUnmoderated,
  setTestImageModerationRow,
} from '@voucha/test-helpers/entities/image-storage-fixtures'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import { getImageByIdFromPrimary } from '../../../../services/images/get.mts'
import { handleOpenAIModerationOmniSingleJob } from '../openai-moderation-omni-single.mts'

type OmniSingleJob = Parameters<typeof handleOpenAIModerationOmniSingleJob>[0]

function makeJob(data: Partial<DeleteFlaggedImageHashData>): OmniSingleJob {
  return {
    name: OPENAI_MODERATION_DELETE_FLAGGED_HASH_JOB.name,
    data,
  } as OmniSingleJob
}

describe('handleOpenAIModerationOmniSingleJob flagged-hash page', () => {
  it('deletes one page, enqueues continuation with afterId, finishes remaining rows, and rejects missing hash', async context => {
    context.onTestFinished(
      overrideDynamicConfigFieldsForTest(openaiModerationWorkConfig, {
        flagged_image_hash_batch_size: 2,
      }),
    )
    const sha256 = randomBytes(32)
    const sha256Hex = sha256.toString('hex')
    const { s3Key } = await registerTestImageStorageObject(sha256)
    const ids: string[] = []
    for (let i = 0; i < 3; i++) {
      const user = await createTestUser()
      const id = await insertTestImage(user.id)
      await resetTestImageToSharedUnmoderated(id, sha256, s3Key)
      ids.push(id)
    }
    const sorted = ids.toSorted()
    await setTestImageModerationRow(sorted[0]!, {
      results: [{ flagged: true, categories: { harassment: true } }],
      flagged: true,
    })

    const firstResult = await handleOpenAIModerationOmniSingleJob(makeJob({ sha256Hex }))
    expect(firstResult).toEqual({ success: true })
    expect((await getImageByIdFromPrimary(sorted[0]!, true))?.deleted_at).toBeInstanceOf(Date)
    expect((await getImageByIdFromPrimary(sorted[1]!, true))?.deleted_at).toBeInstanceOf(Date)
    expect((await getImageByIdFromPrimary(sorted[2]!, true))?.deleted_at).toBeNull()

    const queued = await readAllQueueJobs(backgroundQueue)
    const continuation = queued.find(
      job =>
        job.name === OPENAI_MODERATION_DELETE_FLAGGED_HASH_JOB.name &&
        (job.data as DeleteFlaggedImageHashData).sha256Hex === sha256Hex &&
        (job.data as DeleteFlaggedImageHashData).afterId === sorted[1]!,
    )
    expect(continuation).toBeDefined()

    const secondResult = await handleOpenAIModerationOmniSingleJob(
      makeJob(continuation!.data as DeleteFlaggedImageHashData),
    )
    expect(secondResult).toEqual({ success: true })
    expect((await getImageByIdFromPrimary(sorted[2]!, true))?.deleted_at).toBeInstanceOf(Date)

    await expect(handleOpenAIModerationOmniSingleJob(makeJob({ sha256Hex }))).resolves.toEqual({
      success: true,
    })
    await expect(handleOpenAIModerationOmniSingleJob(makeJob({}))).rejects.toThrow(
      'Flagged hash job requires sha256Hex in job.data',
    )
  })
})
