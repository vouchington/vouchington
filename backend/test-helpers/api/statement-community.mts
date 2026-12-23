import { insertTestReleasedModerationTransparencyRollupRow } from '../entities/moderation-transparency-rollups.mts'
import { insertTestModeratorWorkloadDailyTotal } from '../reporting-daily-rollups.mts'
import { createPersonalSuite } from '../../services/eval-runner/personal.mts'
import { createSavedReply } from '../../services/modmail/index.mts'
import { insertTestCommunityRestriction } from '@voucha/test-helpers/entities/community-restrictions'
import { createCommunityAgentPrompt } from '../../services/community-agent-prompts/index.mts'
import type { PrivateUser } from '../../services/users/types.mts'
import {
  insertTestAgentModeration,
  insertTestCommunityPostReview,
  updateTestCommunityPostReviewState,
  setTestCommunityPostReviewAutomodFlag,
  insertTestModerationReport,
  insertTestPost,
} from '@voucha/test-helpers'
export async function seedCommunityModeration(
  user: PrivateUser,
  peer: PrivateUser,
  communityId: string,
) {
  await insertTestReleasedModerationTransparencyRollupRow({
    communityId,
    occurredAt: new Date(Date.now() - 7 * 86400000),
    metric: 'automated_moderation',
    category: 'community_ai',
    count: 20,
  })
  // A completed day stays in the workload when midnight UTC passes during the test. Today's
  // actions leave it then, because no test job builds their daily total.
  await insertTestModeratorWorkloadDailyTotal({
    day: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    communityId,
    actorUserId: user.id,
    actionType: 'approve',
    count: 1,
  })
  // Community moderators cannot review reports on their own posts.
  const reportedPostId = await insertTestPost({
    communityId,
    createdById: peer.id,
    slug: `reported-${communityId}`,
    title: 'Reported post',
    markdown: 'Please review this post.',
  })
  await insertTestModerationReport({
    reporterUserId: user.id,
    entityType: 'post',
    entityId: reportedPostId,
  })
  await createSavedReply(user.id, communityId, {
    title: 'Acknowledgement',
    body: 'Thanks for reporting this.',
  })
  await insertTestCommunityRestriction({
    communityId,
    activatedById: user.id,
    restrictionType: 'no_links',
  })
  await createPersonalSuite(user, communityId, {
    rule: 'Mentions dogs',
    text: 'A cat',
    matches: false,
  })
  const prompt = await createCommunityAgentPrompt(user.id, communityId, {
    prompt: 'Summarize this discussion.',
  })
  const removed = await insertTestPost({
    createdById: user.id,
    slug: `removed-${communityId}`,
    title: 'Unpublished discussion',
    markdown: 'Unpublished by a community prompt.',
  })
  const flaggedAt = new Date()
  await insertTestCommunityPostReview({ communityId, postId: removed, submittedById: user.id })
  await updateTestCommunityPostReviewState({
    communityId,
    postId: removed,
    unpublishedAt: flaggedAt,
  })
  await insertTestAgentModeration({
    postId: removed,
    agentId: prompt.agent_id,
    promptId: prompt.id,
    flagged: true,
    results: { flagged: true },
  })
  await setTestCommunityPostReviewAutomodFlag({
    postId: removed,
    action: 'unpublish',
    flaggedAt,
    ruleId: prompt.id,
  })
  return prompt.id
}
