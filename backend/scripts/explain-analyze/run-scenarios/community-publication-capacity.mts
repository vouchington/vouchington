import { runModerationBanEvasionContextCapacity } from './moderation-ban-evasion-context-capacity.mts'
import { runModerationQueueClaimCapacity } from './moderation-queue-claim-capacity.mts'
import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { encodeScopedUuidCursor } from '@modules/pagination'
import { getPinnedPosts } from '@services/communities/publications/pinned'
import { searchCommunityAgentModerations } from '@services/community-agent-prompts/moderations'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedCommunityPublicationCapacity } from './community-publication-capacity-fixture.mts'
import { runCommunityPendingReportCapacity } from './community-pending-report-capacity.mts'

const limit = 100

export async function runCommunityPublicationCapacityScenarios(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedCommunityPublicationCapacity(transaction)
    await transaction(`/* analyzeCommunityPublicationCapacity */
      ANALYZE posts, moderation_reports, moderation_report_judgements, community_members,
        community_pinned_posts, community_post_reviews, agent_moderations, community_agent_prompts`)
    await runCommunityPendingReportCapacity(fixture, transaction)
    await runAgentModerations(fixture, transaction)
    await runPinnedPosts(fixture, transaction)
    await runModerationQueueClaimCapacity(
      fixture.communityId,
      fixture.reports,
      fixture.posts,
      transaction,
    )
    await runModerationBanEvasionContextCapacity(
      fixture.communityId,
      fixture.otherCommunityId,
      transaction,
    )
  } finally {
    // Rollback restores statistics rows, but ANALYZE updates relation tuple counts in place.
    await write(`/* analyzeCommunityPublicationCapacityRestoreStats */
      ANALYZE posts, moderation_reports, moderation_report_judgements, community_members,
        community_pinned_posts, community_post_reviews, agent_moderations, community_agent_prompts`)
  }
}

type Fixture = Awaited<ReturnType<typeof seedCommunityPublicationCapacity>>

async function runAgentModerations(
  { communityId, agentPostId, moderationIds, seededRows }: Fixture,
  transaction: TransactionQuery,
) {
  const scenario = 'community-agent-moderations-cap'
  const name = 'searchCommunityAgentModerations'
  const scope = `community:${communityId}:post:${agentPostId}:agent-moderations`
  const finalPageCursor = encodeScopedUuidCursor(moderationIds[limit * 2 - 1]!, scope)
  registerScenarioContract(scenario, {
    seededRows,
    expectations: [{ kind: 'maxProcessedRows', relation: 'agent_moderations', max: limit + 1 }],
  })
  await runAndCapture(
    scenario,
    async () => {
      const first = await searchCommunityAgentModerations(agentPostId, communityId, {
        limit,
        query: transaction,
      })
      assert.deepEqual(
        first.results.map(row => row.id),
        moderationIds.slice(0, limit),
      )
      assert.equal(first.page_info.has_next_page, true)
      assert.equal(
        first.page_info.end_cursor,
        encodeScopedUuidCursor(moderationIds[limit - 1]!, scope),
      )
      const next = await searchCommunityAgentModerations(agentPostId, communityId, {
        limit,
        query: transaction,
        after: first.page_info.end_cursor!,
      })
      assert.deepEqual(
        next.results.map(row => row.id),
        moderationIds.slice(limit, limit * 2),
      )
      assert.equal(next.page_info.has_next_page, true)
      assert.equal(next.page_info.end_cursor, finalPageCursor)
    },
    undefined,
    name,
    {
      transaction,
      exactCapturedNames: [name, name],
      afterCapture: async () => {
        const last = await searchCommunityAgentModerations(agentPostId, communityId, {
          limit,
          query: transaction,
          after: finalPageCursor,
        })
        assert.deepEqual(
          last.results.map(row => row.id),
          moderationIds.slice(limit * 2),
        )
        assert.equal(last.page_info.has_next_page, false)
        assert.equal(last.page_info.end_cursor, null)
      },
    },
  )
}

async function runPinnedPosts(
  { communityId, pinnedIds, seededRows }: Fixture,
  transaction: TransactionQuery,
) {
  const scenario = 'community-pinned-posts-cap'
  const name = 'getPinnedPosts'
  registerScenarioContract(scenario, {
    expectations: [{ kind: 'maxProcessedRows', relation: 'community_pinned_posts', max: 3 }],
    seededRows,
    crossPartition: { posts: 'A community can pin posts created in different months.' },
  })
  await runAndCapture(
    scenario,
    async () => {
      const pins = await getPinnedPosts(communityId, undefined, { query: transaction })
      assert.deepEqual(
        pins.map(row => row.post_id),
        pinnedIds,
      )
      assert.deepEqual(
        pins.map(row => row.order_index),
        [0, 1, 2],
      )
    },
    undefined,
    name,
    { exactCapturedNames: [name], transaction },
  )
}
