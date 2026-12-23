import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { reserveClassifierRun } from '../../../../services/classifier-runs/index.mts'
import { requestCommunityModerationRun } from '../../../../services/communities/publications/moderation-run.mts'
import { createCommunityModerationRunAdapter } from '../../../../services/community-agent-prompts/index.mts'
import {
  recordAutomodActionFeedback,
  searchRecentAutomodActions,
} from '../../../../services/moderation-training/index.mts'
import type { CommunityModerationFixture } from './community-moderation-fixture.mts'

/** The request a submission, approval or edit writes, in its own committed transaction. */
export async function requestTestCommunityModerationRun(
  postId: string,
  intent?: Parameters<typeof requestCommunityModerationRun>[2],
): Promise<boolean> {
  await using query = await beginTransaction()
  const requested = await requestCommunityModerationRun(query, postId, intent)
  await query.commit()
  return requested
}

/** The request a submission or edit of a waiting post writes, then the reservation. */
export async function reserveWaitingCommunityModerationRun(
  fixture: Pick<CommunityModerationFixture, 'postId' | 'subject'>,
) {
  if (!(await requestTestCommunityModerationRun(fixture.postId))) {
    throw new Error('the waiting post was not requested')
  }
  const reserved = await reserveClassifierRun(
    createCommunityModerationRunAdapter(),
    fixture.subject,
  )
  if (reserved.kind !== 'reserved') throw new Error(`Expected a reservation, got ${reserved.kind}`)
  return reserved.run
}

/** The community's recent automod actions, as its moderators list them. */
export async function readTestRecentAutomodActions(communityId: string) {
  return (await searchRecentAutomodActions(communityId)).actions
}

/** A moderator's reinstate of one recent action, as automod feedback submits it. */
export function submitTestAutomodReinstate(
  communityId: string,
  actorUserId: string,
  sourceKey: string,
) {
  return recordAutomodActionFeedback({
    communityId,
    actorUserId,
    sourceKey,
    outcome: 'false_positive',
    action: 'reinstate',
  })
}

/** Puts the post's publication under platform control, which community automod never overrides. */
export async function setTestCommunityPostReviewPlatformOverride(
  postId: string,
  overriddenById: string,
): Promise<void> {
  await write(sql`/* setTestCommunityPostReviewPlatformOverride */
    UPDATE community_post_reviews
    SET platform_override_at = now(), platform_override_by_id = ${overriddenById},
      platform_override_action = 'approve'
    WHERE post_id = ${postId}
  `)
}
