import type { PrivateUser } from '../../services/users/types.mts'
import { rejectPublication } from '../../services/communities/publications/moderate.mts'
import { getTestPostReviewVersion } from './post-moderation-reads.mts'

/** Rejects a waiting community post as a moderator who has just loaded it. */
export async function rejectTestCommunityPost(
  moderator: PrivateUser,
  communityId: string,
  postId: string,
  reason?: string,
): Promise<void> {
  await rejectPublication(moderator, communityId, postId, {
    reason,
    reviewVersion: await getTestPostReviewVersion(postId),
  })
}
