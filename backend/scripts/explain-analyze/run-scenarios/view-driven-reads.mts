import { read } from '@data-stores/psql'
import { getActiveCommunityAgentPromptPage } from '@services/community-agent-prompts/get-active-prompts'
import { captureAutotaggerAgentCandidateTopicIds } from '@services/autotagger/agent/candidates'
import { getRecoverableOAuthAuthorizationIds } from '@services/oauth/authorization-exchange-recovery'
import { isEngagementEmailsEnabled } from '@services/users/engagement-emails'
import { buildIdentityVerificationPaidMembershipGate } from '@services/identity-verification/attempt-grants'
import { searchListItems } from '@services/lists/items'
import { searchFollowedFeed } from '@services/lists/followed-feed'
import {
  importCommunityListFeedItemsSourceSql,
  importCommunityListPostsSourceSql,
} from '@services/lists/import'
import { getModerationSummaryRecipients } from '@services/communities/moderation-summary-recipients'
import { getCommunitiesWorkLimit } from '@services/communities/work-limits'
import { detectRssFeedItemLanguageBatch } from '@services/language-detection/batch-detect'
import { runIneligibleCollectionPageScenarios } from './ineligible-collection-pages.mts'
import { runModerationSummaryReportScenario } from './moderation-summary-reports.mts'
import { runAndCapture, seedPostId, seedUser } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import { refreshViewDrivenOAuthActiveExpiries } from '../seed-data/view-driven-oauth.mts'
import { registerScenarioContract } from '../plan-expectations.mts'

export async function runViewDrivenReadScenarios(): Promise<void> {
  const { rows: rssItems } = await read<{ id: string }>(
    `/* viewDrivenRssFixture */ SELECT id FROM rss_feed_items
     WHERE data ->> 'title' = 'Seed Item 0' LIMIT 1`,
  )
  const rssItemId = rssItems[0]?.id
  if (!rssItemId) throw new Error('Missing view-driven RSS language fixture')
  registerScenarioContract('detect-rss-feed-item-language-batch', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'rss_feed_item_sources', max: 100 },
      { kind: 'maxProcessedRows', relation: 'rss_feeds', max: 100 },
    ],
  })
  await runAndCapture(
    'detect-rss-feed-item-language-batch',
    () => detectRssFeedItemLanguageBatch([rssItemId]),
    undefined,
    'detectRssFeedItemLanguageBatch',
  )

  const moderationRecipientPageSize = getCommunitiesWorkLimit('summary_email_batch_size')
  registerScenarioContract('moderation-summary-recipients', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: [
          'idx_community_members__active_moderator_user_id',
          'users_pkey',
          'idx_user_email_addresses__user_primary',
        ],
        noSort: true,
      },
      // The ordered moderator walk must reach users by key, not scan the seeded population.
      {
        kind: 'maxProcessedRows',
        relation: 'community_members',
        max: moderationRecipientPageSize,
      },
      { kind: 'maxProcessedRows', relation: 'users', max: moderationRecipientPageSize },
      {
        kind: 'boundedIndexRead',
        relation: 'user_email_addresses',
        index: 'idx_user_email_addresses__user_primary',
        keys: ['user_id'],
      },
      {
        kind: 'maxProcessedRows',
        relation: 'user_email_addresses',
        max: moderationRecipientPageSize * 2,
      },
    ],
  })
  await runAndCapture('moderation-summary-recipients', () =>
    getModerationSummaryRecipients().then(recipients => {
      if (!recipients.recipients.some(({ id }) => id === seedUuid(1, '01'))) {
        throw new Error('Seeded moderator was not eligible for a moderation summary')
      }
      return recipients
    }),
  )
  await runModerationSummaryReportScenario()

  const listId = seedUuid(0, '34')
  registerScenarioContract('search-list-items', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'user_list_posts', max: 96 },
      { kind: 'maxProcessedRows', relation: 'posts', max: 192 },
    ],
    seededRows: { user_list_posts: 16_480 },
  })
  await runAndCapture('search-list-items', () =>
    searchListItems(listId, { limit: 25, read: false, currentUserId: seedUser.id }),
  )

  registerScenarioContract('followed-list-feed', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'user_list_posts', max: 5000 },
      { kind: 'maxProcessedRows', relation: 'relation__user__follow__list', max: 100 },
      { kind: 'maxProcessedRows', relation: 'posts', max: 200 },
    ],
    seededRows: { user_list_posts: 16_480, relation__user__follow__list: 100 },
  })
  await runAndCapture('followed-list-feed', () =>
    searchFollowedFeed(seedUuid(1, '01'), { isAdministrator: false, limit: 20 }),
  )

  registerScenarioContract('import-community-list', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'community_list_posts', max: 50 },
      { kind: 'maxProcessedRows', relation: 'community_list_rss_feeds', max: 20 },
      { kind: 'maxProcessedRows', relation: 'posts', max: 100 },
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 1000 },
    ],
    seededRows: { community_list_posts: 35, community_list_rss_feeds: 2 },
  })
  await runAndCapture('import-community-list', async () => {
    const params = [seedUuid(2, '34'), seedUuid(0, '14')]
    await read(
      importCommunityListPostsSourceSql(
        seedUuid(2, '34'),
        seedUuid(0, '14'),
        {
          kind: 'user',
          userId: seedUser.id,
          staffRole: null,
        },
        50,
      ),
    )
    await read(importCommunityListFeedItemsSourceSql, [...params, 20, 50, 50])
  })

  registerScenarioContract('active-community-agent-prompts', {
    expectations: [{ kind: 'maxProcessedRows', relation: 'memberships', max: 50 }],
  })
  await runAndCapture('active-community-agent-prompts', () =>
    getActiveCommunityAgentPromptPage(seedUuid(0, '14'), null, 30),
  )

  registerScenarioContract('identity-verification-attempt-membership-gate', {
    expectations: [{ kind: 'maxProcessedRows', relation: 'memberships', max: 25 }],
    seededRows: { memberships: 300 },
  })
  await runAndCapture('identity-verification-attempt-membership-gate', async () => {
    const { rows } = await read(buildIdentityVerificationPaidMembershipGate(seedUser.id))
    if (rows.length !== 1) throw new Error('Seeded paid membership gate did not match')
  })

  registerScenarioContract('autotagger-agent-candidate-topics', {
    expectations: [
      { kind: 'queryBinds', token: 'membership_id' },
      { kind: 'maxProcessedRows', relation: 'memberships', max: 3000 },
    ],
  })
  await runAndCapture('autotagger-agent-candidate-topics', () =>
    captureAutotaggerAgentCandidateTopicIds(read, { postId: seedPostId, rssFeedItemId: null }),
  )

  registerScenarioContract('engagement-email-eligibility', {
    expectations: [
      { kind: 'custom', name: 'engagementEmailEligibility' },
      { kind: 'noSeqScan', relation: 'users' },
      { kind: 'maxProcessedRows', relation: 'users', max: 1 },
      { kind: 'maxProcessedRows', relation: 'user_suspensions', max: 1 },
    ],
  })
  await runAndCapture('engagement-email-eligibility', () =>
    isEngagementEmailsEnabled(seedUuid(5, '01')),
  )

  await refreshViewDrivenOAuthActiveExpiries()
  registerScenarioContract('recoverable-oauth-authorizations', {
    expectations: [{ kind: 'maxProcessedRows', relation: 'oauth_authorizations', max: 1000 }],
  })
  await runAndCapture(
    'recoverable-oauth-authorizations',
    () => getRecoverableOAuthAuthorizationIds(25),
    undefined,
    ['getRecoverableOAuthAuthorizationIds:page', 'getRecoverableOAuthAuthorizationIds'],
  )
  // Same order as the previous top-level step: after view-driven reads, before topic import.
  await runIneligibleCollectionPageScenarios()
}
