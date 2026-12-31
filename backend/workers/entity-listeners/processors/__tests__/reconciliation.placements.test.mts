import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestCommunity } from '@voucha/test-helpers/entities/communities'
import {
  insertTestProfileLinkWithImage,
  setTestCommunitySurfaceImages,
} from '@voucha/test-helpers/entities/media-surface-writes'
import { createRestrictedStaydownCase } from '@voucha/test-helpers/services/copyright-notices/staydown-fixture'
import { readCopyrightStaydownMatches } from '@voucha/test-helpers/data-stores/psql/copyright-staydown'
import { reviewCopyrightStaydownMatch } from '@services/copyright-notices/staydown-review'
import { streamEntityReconciliationCandidateBatches } from '@services/entity-listener-reconciliation'
import { reconcileEntityBatches } from '../reconciliation-batches.mts'
import { reconcileEntity, enqueueReconciledReportingDays } from '../reconciliation.mts'

async function placeImage(surface: string, userId: string, imageId: string) {
  if (surface === 'profile link') {
    return insertTestProfileLinkWithImage(userId, imageId)
  }
  const community = await insertTestCommunity({ createdById: userId, visibility: 'public' })
  await setTestCommunitySurfaceImages(
    community.id,
    surface === 'community profile' ? { profileImageId: imageId } : { bannerImageId: imageId },
  )
  return community.id
}

describe('placement reconciliation', () => {
  it.each(['profile link', 'community profile', 'community banner'])(
    'recovers a lost %s image check and preserves review on replay',
    async surface => {
      const { noticeId, imageIds, moderator } = await createRestrictedStaydownCase()
      const imageId = imageIds[0]!
      const owner = await createTestUser()
      const start = new Date(Date.now() - 1000)
      const ownerId = await placeImage(surface, owner.id, imageId)
      const end = new Date(Date.now() + 1000)
      async function* ownPages() {
        for await (const page of streamEntityReconciliationCandidateBatches({ start, end })) {
          const own = page.filter(row => row.entityId === ownerId)
          if (own.length) yield own
        }
      }
      const replay = () =>
        reconcileEntityBatches(ownPages(), reconcileEntity, {
          hasMore: () => false,
          onMore: async () => {},
          enqueueReportingDays: enqueueReconciledReportingDays,
        })
      expect(await readCopyrightStaydownMatches(noticeId)).toEqual([])
      await replay()
      const matches = await readCopyrightStaydownMatches(noticeId)
      expect(matches).toEqual([
        expect.objectContaining({ image_id: imageId, match_kind: 'exact', reviewed_at: null }),
      ])
      await reviewCopyrightStaydownMatch({
        noticeId,
        matchId: matches[0]!.id,
        actorUserId: moderator.id,
      })
      const reviewed = await readCopyrightStaydownMatches(noticeId)
      expect(reviewed[0]!.reviewed_by_id).toBe(moderator.id)
      await replay()
      expect(await readCopyrightStaydownMatches(noticeId)).toEqual(reviewed)
    },
  )
})
