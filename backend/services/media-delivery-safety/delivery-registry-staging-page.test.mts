import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { completedUpload } from '@voucha/test-helpers/entities/copyright-uploads'
import { withTestMediaRecoveryBacklog } from '@voucha/test-helpers/media-delivery-recovery'
import { stageImagePlacementDeliveryRecordPage } from './delivery-registry-staging-page.mts'

describe('image registry staging', () => {
  it('continues global image pages past private registry decisions', async () => {
    const owner = await createTestUserDirect()
    const id = await completedUpload(owner.id, 'audio/wav', randomBytes(32))
    await withTestMediaRecoveryBacklog(owner.id, 2, async ({ scanBefore, placements }) => {
      // Start immediately before the private decision in the shared registry.
      let after = { placement_id: id, placement_revision: -1, image_id: id }
      const pending = new Set(placements.map(row => row.imageId))
      for (let index = 0; index < 100 && pending.size; index++) {
        const page = await stageImagePlacementDeliveryRecordPage({ scanBefore, after }, 1)
        expect(page.after?.image_id).toBeTypeOf('string')
        if (!page.after) break
        after = page.after
        pending.delete(after.image_id)
        if (!page.hasMore) break
      }
      expect(pending.size).toBe(0)
    })
  })
})
