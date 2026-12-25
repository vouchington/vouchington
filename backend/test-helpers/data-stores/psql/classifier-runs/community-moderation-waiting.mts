import { beginTransaction, read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  requestClassifierRuns,
  reserveClassifierRun,
} from '../../../../services/classifier-runs/index.mts'
import { requestCommunityModerationRun } from '../../../../services/communities/publications/moderation-run.mts'
import { createCommunityModerationRunAdapter } from '../../../../services/community-agent-prompts/index.mts'
import {
  recordAutomodActionFeedback,
  searchRecentAutomodActions,
} from '../../../../services/moderation-training/index.mts'
import { getTestPostReviewVersion } from '../../../index.mts'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG,
  type CommunityModerationFixture,
} from './community-moderation-fixture.mts'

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

/**
 * Asks again about the post's unchanged text: re-arms its request with the review version an
 * Approve rule needs, then reserves it.
 */
export async function reserveRearmedCommunityModerationRun(
  fixture: Pick<CommunityModerationFixture, 'postId' | 'subject' | 'inputSha256'>,
) {
  await requestClassifierRuns(write, {
    subject: fixture.subject,
    inputSha256: fixture.inputSha256,
    classifierSlugs: [COMMUNITY_MODERATION_CLASSIFIER_SLUG],
    inputReviewVersion: await getTestPostReviewVersion(fixture.postId),
  })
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

/** The questions of the answers a later question replaced, which the post keeps. */
export async function readReplacedCommunityModerationQuestions(
  postId: string,
): Promise<Array<{ rule_question: string; is_flagged: boolean }>> {
  const { rows } = await read<{ rule_question: string; is_flagged: boolean }>(sql`
    /* readReplacedCommunityModerationQuestions */
    SELECT rule_question, is_flagged FROM agent_moderations
    WHERE post_id = ${postId} AND deleted_at IS NOT NULL ORDER BY id LIMIT 100
  `)
  return rows
}
