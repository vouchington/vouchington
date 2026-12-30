import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as imageEnqueues from '@queues/content-analysis/enqueues/image-jobs'
import * as completeUploadModule from '@services/images/complete-upload'
import { recordCopyrightStaydownExactMatch } from '@services/copyright-notices/staydown-matches'
import { getImageByIdFromPrimary } from '@services/images/get'
import { createTestUser, insertPendingTestImage } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  insertTestImageForStaydownSha256,
  readCopyrightStaydownMatches,
} from '@voucha/test-helpers/data-stores/psql/copyright-staydown'
import { createRestrictedStaydownCase } from '@voucha/test-helpers/services/copyright-notices/staydown-fixture'

describe('staydown exact match on upload completion', () => {
  beforeEach(() => {
    vi.spyOn(imageEnqueues, 'enqueueStaydownHash').mockResolvedValue(undefined as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('publishes from /completions without recording a match directly', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const existing = await getImageByIdFromPrimary(staydownCase.imageIds[0]!)
    const uploader = await createTestUser()
    const pendingId = await insertPendingTestImage(uploader.id)
    vi.spyOn(completeUploadModule, 'completeImageUpload').mockResolvedValue(existing!)
    const request = createRequest()
    await request.authenticateAs(uploader)

    const response = await request.post(`/api/v1/images/${pendingId}/completions`).expect(200)

    expect(response.body.image).toEqual({ id: existing!.id, upload_status: 'complete' })
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([])
  })

  it('stores the exact match under the uploader own image id when recording runs (switch off)', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const confirmed = await getImageByIdFromPrimary(staydownCase.imageIds[0]!)
    const uploader = await createTestUser()
    const ownImageId = await insertTestImageForStaydownSha256(uploader.id, confirmed!.sha_256!)

    await recordCopyrightStaydownExactMatch({ imageId: ownImageId })

    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([
      expect.objectContaining({
        image_id: ownImageId,
        uploaded_by_id: uploader.id,
        match_kind: 'exact',
        hamming_distance: 0,
        reviewed_at: null,
      }),
    ])
  })
})
