import { SEED_PREFIX, runAndCapture, seedTopicId, seedUser } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { withRollbackFixture } from './rollback-fixture.mts'
import {
  getCommunityModmailInbox,
  getConversationsByCreatedById,
  getMyDirectConversations,
  getPlatformStats,
  getRevenue,
  getUserBookmarkCounts,
  searchTopicAliases,
  updateTopicRatingStats,
} from '../run-services.mts'
import { runAdminUserSearchScenarios } from './admin-user-search.mts'
import { runExperienceSearchScenarios } from './experience-search.mts'
import { runUserRemovedPostPageScenarios } from './user-removed-post-pages.mts'
import { runViewDrivenHostnameScenarios } from './view-driven-hostnames.mts'
import { runTopicExperienceInsightsScenario } from './topic-experience-insights.mts'

export async function runTopicAliasSearchScenarios(): Promise<void> {
  // Byte-ordered idx_topic_aliases__alias_c serves prefix range, keyset cursor, and ORDER BY
  // in both custom and generic plans with no Sort, stopping after one page.
  registerScenarioContract('search-topic-aliases', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_topic_aliases__alias_c', 'topics_pkey'],
        noSort: true,
      },
      { kind: 'custom', name: 'topicAliasPrefixCandidates' },
    ],
  })
  const firstAliasPage = await searchTopicAliases({ prefixQuery: 'seed', limit: 25 })
  await runAndCapture('search-topic-aliases', () =>
    searchTopicAliases({ prefixQuery: 'seed', limit: 25 }),
  )
  if (firstAliasPage.hasNextPage && firstAliasPage.endAlias) {
    registerScenarioContract('search-topic-aliases-cursor', {
      expectations: [
        {
          kind: 'usesIndexes',
          indexes: ['idx_topic_aliases__alias_c', 'topics_pkey'],
          noSort: true,
        },
        { kind: 'custom', name: 'topicAliasPrefixCandidates' },
      ],
    })
    await runAndCapture('search-topic-aliases-cursor', () =>
      searchTopicAliases({ prefixQuery: 'seed', limit: 25, after: firstAliasPage.endAlias! }),
    )
  }
  registerScenarioContract('search-topic-aliases-selective-prefix', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_topic_aliases__alias_c', 'topics_pkey'],
        noSort: true,
      },
      { kind: 'custom', name: 'topicAliasPrefixCandidates' },
    ],
  })
  await runAndCapture('search-topic-aliases-selective-prefix', async () => {
    const page = await searchTopicAliases({ prefixQuery: 'seed-alias-199', limit: 25 })
    if (page.results.length !== 11 || page.hasNextPage) {
      throw new Error(
        `Expected 11 selective alias matches for seed-alias-199, got ${page.results.length}`,
      )
    }
  })
  registerScenarioContract('search-topic-aliases-unfiltered', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_topic_aliases__alias_c', 'topics_pkey'],
        noSort: true,
      },
      { kind: 'maxProcessedRows', relation: 'topic_aliases', max: 120 },
      { kind: 'maxProcessedRows', relation: 'topics', max: 40 },
    ],
  })
  await withRollbackFixture(async transaction => {
    // Standalone hashtags sort before the linked aliases and must not consume the page budget.
    await transaction(`/* seedUnlinkedAliasPrefix */
      INSERT INTO topic_aliases (alias)
      SELECT '000-unlinked-' || n FROM generate_series(1, 256) AS fixture(n)`)
    await runAndCapture('search-topic-aliases-unfiltered', () => searchTopicAliases({ limit: 25 }))
  })
}

export async function runEntityTailScenarios(): Promise<void> {
  await runTopicExperienceInsightsScenario()

  await runAndCapture('topic-rating-stats', () => updateTopicRatingStats(seedTopicId))

  await runViewDrivenHostnameScenarios()

  await runAdminUserSearchScenarios()

  await runTopicAliasSearchScenarios()

  await runExperienceSearchScenarios()

  // User bookmark counts — dynamic UNION ALL of COUNT queries across bookmark tables
  await runAndCapture('user-bookmark-counts', () => getUserBookmarkCounts(seedUser.id))

  // Conversations list by user
  await runAndCapture('conversations-by-user', () =>
    getConversationsByCreatedById(seedUser.id, { limit: 25 }),
  )
  registerScenarioContract('direct-message-inbox-page', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_conversations__direct_message_activity'],
        noSort: true,
      },
    ],
  })
  await runAndCapture('direct-message-inbox-page', () =>
    getMyDirectConversations(seedUser.id, {
      after: {
        timestamp: '2026-01-01T00:08:20.000000Z',
        id: `${SEED_PREFIX}-0c00-7000-8000-0000000001f4`,
      },
      limit: 25,
    }),
  )
  registerScenarioContract('modmail-inbox-page', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_conversations__modmail_community_activity'],
        noSort: true,
      },
    ],
  })
  await runAndCapture('modmail-inbox-page', () =>
    getCommunityModmailInbox(`${SEED_PREFIX}-1400-7000-8000-000000000000`, {
      after: {
        timestamp: '2026-01-01T00:08:20.000000Z',
        id: `${SEED_PREFIX}-0d00-7000-8000-0000000001f4`,
      },
      limit: 25,
    }),
  )
  await runUserRemovedPostPageScenarios()

  // Platform stats — 6 scalar COUNT subqueries
  registerScenarioContract('platform-stats', {
    expectations: [{ kind: 'maxProcessedRows', relation: 'mv_platform_stats', max: 1 }],
  })
  await runAndCapture('platform-stats', () => getPlatformStats())
  for (const [id, start] of [
    ['revenue-7d', new Date(Date.now() - 7 * 86400000)],
    ['revenue-all', new Date(0)],
  ] as const) {
    registerScenarioContract(id, {
      seededRows: { membership_changes: 1 },
      expectations: [
        { kind: 'maxProcessedRows', relation: 'memberships', max: 1000 },
        { kind: 'maxProcessedRows', relation: 'membership_source_states', max: 1000 },
        { kind: 'maxProcessedRows', relation: 'membership_changes', max: 3000 },
      ],
    })
    await runAndCapture(id, () => getRevenue(start))
  }
}
