import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestCommunity } from '@voucha/test-helpers/entities/communities'
import {
  insertTestCommunityReviewChange,
  insertTestPendingCommunityPostReview,
} from '@voucha/test-helpers/entities/community-post-reviews'
import {
  insertTestPostClearanceChange,
  setTestPostClearanceStatus,
} from '@voucha/test-helpers/entities/post-clearance'
import { readTestPostClearanceAuthor } from '@voucha/test-helpers/entities/post-clearance-reads'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
describe('decision history authors', () => {
  it('accepts authorless post and community decisions without treating the actor as the author', async () => {
    const actor = await createTestUser()
    const community = await insertTestCommunity({ createdById: actor.id })
    const postId = await insertTestPost({
      title: 'Authorless system post',
      slug: `authorless-${randomUUID()}`,
      markdown: 'System-authored test post',
      createdById: null,
      communityId: community.id,
      clearanceStatus: 'pending',
    })
    const clearance = await setTestPostClearanceStatus(postId, 'approved', actor.id)
    expect(clearance).not.toBeNull()
    expect(await readTestPostClearanceAuthor(clearance!.id)).toBeNull()
    await insertTestPendingCommunityPostReview({ communityId: community.id, postId })
    expect(
      await insertTestCommunityReviewChange({
        communityId: community.id,
        postId,
        changedById: actor.id,
      }),
    ).toBeNull()
  })

  it('rejects a decision for a missing post', async () => {
    await expect(
      insertTestPostClearanceChange({ postId: randomUUID(), status: 'approved' }),
    ).rejects.toThrow('history post does not exist')
  })
})
