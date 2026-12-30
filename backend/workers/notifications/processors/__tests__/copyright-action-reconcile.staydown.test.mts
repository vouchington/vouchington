import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import {
  insertTestImageForStaydownSha256,
  readCopyrightStaydownEntries,
  readCopyrightStaydownMatches,
  readImageSha256ForStaydownTest,
} from '@voucha/test-helpers/data-stores/psql/copyright-staydown'
import { createRestrictedStaydownCase } from '@voucha/test-helpers/services/copyright-notices/staydown-fixture'
import { copyrightActionReconcileProcessors as stages } from '../copyright-action-reconcile.mts'

describe('copyright action reconcile staydown stage', () => {
  it('completes a pending staydown entry and records exact copy matches', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const [entry] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    const sha = await readImageSha256ForStaydownTest(staydownCase.imageIds[0]!)
    const uploader = await createTestUser()
    const copy = await insertTestImageForStaydownSha256(uploader.id, sha)

    const result = await stages.staydown({}, [entry!.id])
    expect(result).toEqual({ enqueued: 0, hasMore: false })

    const [done] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    expect(done?.exact_backfill_completed_at).toBeInstanceOf(Date)
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([
      expect.objectContaining({ image_id: copy, match_kind: 'exact' }),
    ])
  })
})
