import { runCommunityRaidSuggestionCapacity } from './community-raid-suggestion-capacity.mts'
import { runCommunityBanSignalCapacity } from './community-ban-signal-capacity.mts'
import { runCommunityInviteCleanupCapacity } from './community-invite-cleanup-capacity.mts'
import { runCommunityListFeedAdmission } from './community-list-feed-admission.mts'
import { runCommunityAgentPromptPageScenarios } from './community-agent-prompt-pages.mts'
import { runCommunityMembershipCapScenarios } from './community-membership-caps.mts'
import { runApplicationQuestionListScenario } from './community-application-question-list.mts'
import { runCommunityBanPageScenarios } from './community-ban-pages.mts'
import { randomUUID } from 'node:crypto'
import { beginTransaction, read } from '@data-stores/psql'
import { createCommunityLifecycleNotifications } from '@services/notifications'
import { createCommunityPostReview } from '@services/communities/publications/add'
import { insertCommunity } from '@services/communities/create-insert'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runInviteRedeem, runParticipantRead } from './community-write-round-trips.mts'
import { runModmailFirstReplyScenario } from './modmail-first-reply.mts'
import { runModmailOpeningScenario } from './modmail-option-a.mts'
import { runConversationParticipantAdmission } from './conversation-participant-admission.mts'
import { runAndCapture, seedUser, heavyFollowUser, seedPostId } from '../run-support.mts'

async function seededCommunityId(): Promise<string> {
  const { rows } = await read<{ id: string }>(
    `/* explainCommunityRoundTripsCommunity */ SELECT id FROM communities WHERE slug = 'seed-community-0'`,
  )
  if (!rows[0]) throw new Error('The community round-trip scenarios need seed-community-0')
  return rows[0].id
}

// The post and the community with the caller's standing come back in one statement. The seeded
// post carries no community, so the call stops at the post-scope check after that read.
async function runPostReviewLoad(communityId: string): Promise<void> {
  registerScenarioContract('community-post-review-load', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['communities_pkey'] },
      {
        kind: 'usesIndexes',
        indexes: ['idx_community_members__unique', 'idx_community_members__user_id_id'],
        anyOf: true,
      },
      // Both modes read one post, one community and one membership row; budgets add 20%.
      { kind: 'maxProcessedRows', relation: 'posts', max: 2 },
      { kind: 'maxProcessedRows', relation: 'communities', max: 2 },
      { kind: 'maxProcessedRows', relation: 'community_members', max: 2 },
    ],
  })
  await runAndCapture(
    'community-post-review-load',
    async () => {
      await using transaction = await beginTransaction()
      const reviewWrite = createCommunityPostReview(seedUser.id, seedPostId, communityId, {
        query: transaction,
      })
      // oxlint-disable-next-line promise/prefer-catch -- Success deliberately throws; only the review write's rejection may satisfy this assertion.
      await reviewWrite.then(
        () => {
          throw new Error('The seeded post must not belong to the seeded community')
        },
        (err: unknown) => {
          if ((err as { status?: number }).status !== 422) throw err
        },
      )
      await transaction.rollback()
    },
    undefined,
    'createCommunityPostReview:load',
  )
}

// Two notifications in one insert, rolled back.
async function runLifecycleNotifications(communityId: string): Promise<void> {
  registerScenarioContract('community-lifecycle-notifications', {
    // Both modes insert two rows; budget adds 20%.
    expectations: [{ kind: 'maxProcessedRows', relation: 'notifications', max: 3 }],
  })
  await runAndCapture(
    'community-lifecycle-notifications',
    async () => {
      await using transaction = await beginTransaction()
      const created = await createCommunityLifecycleNotifications(
        [seedUser.id, heavyFollowUser.id].map(userId => ({
          userId,
          communityId,
          kind: 'community_ownership_received' as const,
          eventKey: `explain-lifecycle:${randomUUID()}`,
        })),
        { query: transaction },
      )
      if (created.length !== 2) throw new Error('Both lifecycle notifications must be inserted')
      await transaction.rollback()
    },
    undefined,
    'createCommunityLifecycleNotifications',
  )
}

// The community and its owner membership are inserted by one statement, rolled back.
async function runCommunityCreate(): Promise<void> {
  registerScenarioContract('community-create', {
    // Both modes insert one community and one owner membership; budgets add 20%.
    expectations: [
      { kind: 'maxProcessedRows', relation: 'communities', max: 2 },
      { kind: 'maxProcessedRows', relation: 'community_members', max: 2 },
    ],
  })
  await runAndCapture(
    'community-create',
    async () => {
      await using transaction = await beginTransaction()
      const id = randomUUID()
      await insertCommunity(transaction, {
        id,
        slug: `explain-${id}`,
        defaultLanguage: null,
        currentUserId: seedUser.id,
        provenance: { createdVia: 'system', oauthClientId: null },
        input: { name: 'Explain community' },
      })
      await transaction.rollback()
    },
    undefined,
    'createCommunity',
  )
}

export async function runCommunityRoundTripScenarios(): Promise<void> {
  await runCommunityBanPageScenarios()
  await runCommunityBanSignalCapacity()
  await runCommunityMembershipCapScenarios()
  await runCommunityAgentPromptPageScenarios()
  const communityId = await seededCommunityId()
  await runPostReviewLoad(communityId)
  await runLifecycleNotifications(communityId)
  await runCommunityCreate()
  await runParticipantRead()
  await runConversationParticipantAdmission(communityId)
  {
    await using transaction = await beginTransaction()
    await runModmailOpeningScenario(transaction)
    await runModmailFirstReplyScenario(transaction)
  }
  await runCommunityInviteCleanupCapacity()
  await runInviteRedeem(communityId)
  await runApplicationQuestionListScenario()
  await runCommunityRaidSuggestionCapacity()
  await runCommunityListFeedAdmission()
}
