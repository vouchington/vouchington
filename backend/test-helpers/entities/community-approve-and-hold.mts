import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { waitForBlockedTestWriters } from '../postgres-lock-wait.mts'
import { holdPostForAutomodFlag } from '../../services/communities/publications/agent-moderate.mts'
import { getModerationSystemUserId } from '../../services/users/system-users.mts'
import type { holdTestCommunityPost } from './community-automod-effects.mts'

/**
 * Commits an approval and the hold that follows it only after `racingWrite` has queued behind them,
 * so it passed its own checks while the post was still waiting. Returns what it threw.
 */
export async function approveAndHoldTestCommunityPostUnder(
  input: Parameters<typeof holdTestCommunityPost>[0],
  marker: string,
  racingWrite: () => Promise<unknown>,
): Promise<unknown> {
  const moderationSystemUserId = await getModerationSystemUserId()
  await using holder = await beginTransaction()
  await holder(sql`/* approveAndHoldTestCommunityPostUnder */
    UPDATE community_post_reviews
    SET reviewed_at = CURRENT_TIMESTAMP, approved_at = CURRENT_TIMESTAMP
    WHERE post_id = ${input.postId}`)
  await holdPostForAutomodFlag(holder, { ...input, moderationSystemUserId })
  const outcome = racingWrite().catch((err: unknown) => err)
  await waitForBlockedTestWriters(holder, marker, 1)
  await holder.commit()
  return await outcome
}
