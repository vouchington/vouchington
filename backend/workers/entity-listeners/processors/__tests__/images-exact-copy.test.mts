import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { S3Buckets } from '../../../../modules/aws/index.mts'
import * as moderationEnqueues from '@queues/openai-moderation/enqueues'
import { completeImageUpload } from '../../../../services/images/complete-upload.mts'
import { finalizeImageMetadata } from '../../../../services/images/upload-state.mts'
import { createTestUser, insertPendingTestImage } from '@voucha/test-helpers'
import { putS3Object } from '@voucha/test-helpers/aws-emulator-s3'
import {
  insertTestImageForStaydownSha256,
  readCopyrightStaydownMatches,
} from '@voucha/test-helpers/data-stores/psql/copyright-staydown'
import { createRestrictedStaydownCase } from '@voucha/test-helpers/services/copyright-notices/staydown-fixture'
import { processImageCreated } from '../images.mts'

describe('real upload completion to exact-copy staydown alert', () => {
  beforeEach(() => {
    vi.spyOn(moderationEnqueues, 'enqueueCreateImageModeration').mockResolvedValue(
      undefined as never,
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('alerts staff under the second uploader own image id with staydownMatching off', async () => {
    const bytes = Buffer.from(`staydown-real-upload-${crypto.randomUUID()}`)
    const sha256 = createHash('sha256').update(bytes).digest()
    const staydownCase = await createRestrictedStaydownCase()
    const originalOwner = await createTestUser()
    // Seed a confirmed image record matching the exact bytes to be uploaded by the second user.
    const matchingSeedId = await insertTestImageForStaydownSha256(originalOwner.id, sha256)
    void matchingSeedId

    const uploader = await createTestUser()
    const pendingId = await insertPendingTestImage(uploader.id)
    await putS3Object({
      Bucket: S3Buckets.imageUploads,
      Key: pendingId,
      Body: bytes,
      ContentType: 'image/png',
    })

    // Confirm a staydown case whose entry hash matches our real bytes.
    const { setStaydownEntrySha256ForTest } =
      await import('@voucha/test-helpers/data-stores/psql/copyright-staydown')
    await setStaydownEntrySha256ForTest(staydownCase.noticeId, sha256)

    const completed = await completeImageUpload(uploader, pendingId)
    expect(completed.id).toBe(pendingId)
    await finalizeImageMetadata(pendingId, { format: 'png', width: 1, height: 1 })
    await processImageCreated({ id: pendingId })

    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([
      expect.objectContaining({
        image_id: pendingId,
        uploaded_by_id: uploader.id,
        match_kind: 'exact',
        hamming_distance: 0,
        reviewed_at: null,
      }),
    ])
  })
})
