import { getEngagementEmailsWorkLimit } from '@services/engagement-emails/work-limits'
import {
  getFollowNewsSourcesRecipients,
  getFollowTopicsRecipients,
  getPostReferralLinkRecipients,
} from '@services/engagement-emails/engagement-email-recipients'
import {
  COMMUNITY_AGENT_PROMPT_CREATOR_COUNT,
  COMMUNITY_AGENT_PROMPT_TOTAL_ROWS,
} from '../community-agent-prompt-page-ids.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const COMMUNITY_AGENT_PROMPT_FIXTURE_USERS =
  COMMUNITY_AGENT_PROMPT_TOTAL_ROWS + COMMUNITY_AGENT_PROMPT_CREATOR_COUNT
const GLOBAL_ENGAGEMENT_USER_SCAN_BOUND = 20_100 + COMMUNITY_AGENT_PROMPT_FIXTURE_USERS

export async function runEngagementEmailRecipientScenarios(): Promise<void> {
  const pageSize = getEngagementEmailsWorkLimit('dispatch_batch_size')
  const startedAt = new Date()
  const scenarios = [
    ['engagement-follow-topics', () => getFollowTopicsRecipients()],
    ['engagement-post-referral-link', () => getPostReferralLinkRecipients(startedAt)],
    ['engagement-follow-news-sources', () => getFollowNewsSourcesRecipients(startedAt)],
  ] as const
  for (const [id, run] of scenarios) {
    registerScenarioContract(id, {
      // Only the combined page needs sorting to restore claim order.
      expectations: [
        { kind: 'queryBinds', token: 'claimed_at' },
        {
          kind: 'maxProcessedRows',
          relation: 'users',
          max: GLOBAL_ENGAGEMENT_USER_SCAN_BOUND,
        },
        {
          kind: 'boundedIndexRead',
          relation: 'user_email_addresses',
          index: 'idx_user_email_addresses__user_primary',
          keys: ['user_id'],
        },
        {
          kind: 'usesIndexes',
          indexes: ['idx_user_email_addresses__user_primary'],
          // Include misses and rounding in EXPLAIN's per-loop averages.
          maxRows: pageSize * 2,
        },
        {
          kind: 'maxInputRows',
          nodeType: 'Sort',
          max: pageSize,
        },
        { kind: 'maxProcessedRows', relation: 'user_email_addresses', max: 20_100 },
      ],
      seededRows: {
        users: GLOBAL_ENGAGEMENT_USER_SCAN_BOUND,
        user_email_addresses: 40_000,
      },
    })
    await runAndCapture(id, async () => {
      const recipients = await run()
      if (recipients.length === 0) throw new Error(`${id} needs eligible recipients`)
      return recipients
    })
  }
}
