import { randomBytes } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { markImageQuarantinePending } from '@voucha/test-helpers/entities/image-safety'
import {
  insertTestImage,
  registerTestImageStorageObject,
} from '@voucha/test-helpers/entities/images-insert'
import {
  resetTestImageToSharedUnmoderated,
  setTestImageModerationRow,
  getImageFlaggedHashDeletionCompletedAt,
} from '@voucha/test-helpers/entities/image-storage-fixtures'
import { getImageByIdFromPrimary } from '@services/images/get'
import * as imageS3 from '@services/images/s3'
import * as deletion from '../delete-flagged.mts'
import { reconcilePendingImageQuarantines } from '../quarantine-reconciliation.mts'
import { openaiModerationWorkConfig } from '../work-limits.mts'

for (const page of ['quarantine', 'flagged hash']) {
  it(`retries failed ${page} work after untried images`, async context => {
    context.onTestFinished(
      overrideDynamicConfigFieldsForTest(openaiModerationWorkConfig, {
        image_quarantine_batch_size: 1,
      }),
    )
    context.onTestFinished(() => {
      vi.restoreAllMocks()
    })
    const user = await createTestUser()
    async function seed() {
      const hash = randomBytes(32)
      const { s3Key } = await registerTestImageStorageObject(hash)
      const id = await insertTestImage(user.id)
      await resetTestImageToSharedUnmoderated(id, hash, s3Key)
      if (page === 'quarantine') await markImageQuarantinePending(id)
      else
        await setTestImageModerationRow(id, {
          results: [{ flagged: true, categories: { harassment: true } }],
          flagged: true,
        })
      return id
    }
    const outside = await seed()
    const first = await seed()
    const second = await seed()
    const read = (id: string) =>
      getImageByIdFromPrimary(id, true, { includeQuarantinePending: true })
    const before = await read(outside)
    const started = (await read(first))?.quarantine_pending_at
    vi.spyOn(imageS3, 'copyImageToQuarantine').mockResolvedValue(undefined as never)
    const failure = new Error('recovery interrupted')
    const remove = deletion.deleteFlaggedImage
    const attempts = vi.spyOn(deletion, 'deleteFlaggedImage').mockImplementation((id, options) => {
      if (id === first) return Promise.reject(failure)
      return remove(id, options)
    })
    const run = () => reconcilePendingImageQuarantines({ imageIds: [first, second] })
    await expect(run()).rejects.toMatchObject({ errors: [failure] })
    await expect(run()).resolves.toEqual({ reconciled: 1 })
    const done = await read(second)
    expect(done?.deleted_at).toBeInstanceOf(Date)
    const completed =
      page === 'quarantine'
        ? done?.quarantined_at
        : await getImageFlaggedHashDeletionCompletedAt(second)
    expect(completed).toBeInstanceOf(Date)
    await expect(run()).rejects.toMatchObject({ errors: [failure] })
    expect(attempts.mock.calls.map(([id]) => id)).toEqual([first, second, first])
    expect((await read(first))?.quarantine_pending_at).toEqual(started)
    expect(await read(outside)).toEqual(before)
    expect(await getImageFlaggedHashDeletionCompletedAt(outside)).toBeNull()
  })
}
