import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import { createTestExpiryWindow } from './data.mts'

/** Own a narrow future UUIDv7 range, with day 15 for exact 24-month boundaries. */
export function createHistoryRetentionWindow(spanMs: number) {
  const base = new Date(createTestExpiryWindow().firstEligibleDate)
  base.setUTCDate(15)
  return {
    base,
    lowerBoundDate: new Date(base.getTime() - 1),
    upperBoundDate: new Date(base.getTime() + spanMs),
  }
}

/** Synthetic UUIDv7 instants isolate retention fixtures from the shared dirty database. */
export async function insertConfigHistoryAt(
  key: string,
  at: Date,
  changes: Record<string, unknown> = {},
): Promise<string> {
  const id = uuidv7({ msecs: at.getTime() })
  await write(sql`/* insertConfigHistoryAt */
    INSERT INTO dynamic_configuration_revisions (id, configuration_key, revision_type, changes)
    VALUES (${id}, ${key}, 'update', ${JSON.stringify(changes)}::jsonb)`)
  return id
}

export async function insertConfigHistoryBatch(
  key: string,
  at: Date,
  count: number,
): Promise<string[]> {
  const ids = Array.from({ length: count }, (_, index) => uuidv7({ msecs: at.getTime() + index }))
  await write(sql`/* insertConfigHistoryBatch */
    INSERT INTO dynamic_configuration_revisions (id, configuration_key, revision_type, changes)
    SELECT source.id, ${key}, 'update', '{}'::jsonb
    FROM unnest(${ids}::uuid[]) AS source(id)`)
  return ids
}

export async function insertRssSettingHistoryAt(
  feedId: string,
  at: Date,
  enabled: boolean,
  kind: 'enablement' | 'discoverability' = 'enablement',
): Promise<string> {
  const id = uuidv7({ msecs: at.getTime() })
  await write(sql`/* insertRssSettingHistoryAt */
    INSERT INTO rss_feed_setting_changes (id, rss_feed_id, change_type, is_enabled)
    VALUES (${id}, ${feedId}, ${kind}, ${enabled})`)
  return id
}

export async function insertPromptHistoryAt(
  communityId: string,
  promptId: string,
  at: Date,
): Promise<string> {
  const id = uuidv7({ msecs: at.getTime() })
  await write(sql`/* insertPromptHistoryAt */
    INSERT INTO community_agent_prompt_revisions
      (id, community_id, community_agent_prompt_id, revision_type, changes)
    VALUES (${id}, ${communityId}, ${promptId}, 'updated', '{}'::jsonb)`)
  return id
}

export async function insertPromptHistoryBatch(
  communityId: string,
  promptId: string,
  at: Date,
  count: number,
): Promise<string[]> {
  const ids = Array.from({ length: count }, (_, index) => uuidv7({ msecs: at.getTime() + index }))
  await write(sql`/* insertPromptHistoryBatch */
    INSERT INTO community_agent_prompt_revisions
      (id, community_id, community_agent_prompt_id, revision_type, changes)
    SELECT source.id, ${communityId}, ${promptId}, 'updated', '{}'::jsonb
    FROM unnest(${ids}::uuid[]) AS source(id)`)
  return ids
}

export async function insertFollowedImportAt(
  userId: string,
  topicId: string,
  createdAt: Date,
  followedAt: Date,
): Promise<string> {
  const id = uuidv7({ msecs: createdAt.getTime() })
  await write(sql`/* insertFollowedImportAt */
    INSERT INTO user_import_requests
      (id, user_id, entity_type, topic_id, input_value, followed_at)
    VALUES (${id}, ${userId}, 'topic', ${topicId}, ${`retention-topic-${id}`}, ${followedAt})`)
  return id
}

export async function insertPendingImportAt(
  userId: string,
  recommendationPostId: string,
  createdAt: Date,
): Promise<string> {
  const id = uuidv7({ msecs: createdAt.getTime() })
  await write(sql`/* insertPendingImportAt */
    INSERT INTO user_import_requests
      (id, user_id, entity_type, topic_recommendation_post_id, input_value)
    VALUES (${id}, ${userId}, 'topic', ${recommendationPostId}, ${`pending-retention-${id}`})`)
  return id
}

export async function insertTopicRecommendationForRetention(postId: string): Promise<void> {
  await write(sql`/* insertTopicRecommendationForRetention */
    INSERT INTO post_topic_recommendations (post_id, topic_title, topic_slug)
    VALUES (${postId}, ${`Retention ${postId}`}, ${`retention-${postId}`})`)
}

export async function insertTrustedFlaggerChangeAt(
  flaggerId: string,
  changedById: string,
  previousChangeId: string | null,
  changeType: 'suspended' | 'reinstated' | 'revoked',
  at: Date,
): Promise<string> {
  const id = uuidv7({ msecs: at.getTime() })
  await write(sql`/* insertTrustedFlaggerChangeAt */
    INSERT INTO copyright_trusted_flagger_changes (
      id, copyright_trusted_flagger_id, previous_copyright_trusted_flagger_change_id,
      change_type, changed_by_id, reason
    ) VALUES (${id}, ${flaggerId}, ${previousChangeId}, ${changeType}, ${changedById}, 'Retention fixture')`)
  return id
}

/** Release the membership's Stripe binding at `releasedAt` and attribute refunds to it with an old change id. */
export async function insertReleasedRefundAttributionAt(
  membershipSourceId: string,
  membershipId: string,
  userId: string,
  releasedAt: Date,
  changeAt: Date,
): Promise<string> {
  const latestChangeId = uuidv7({ msecs: changeAt.getTime() })
  await write(sql`/* insertReleasedRefundAttributionAt */
    WITH released AS (
      UPDATE membership_lineage_bindings binding
      SET released_at = ${releasedAt}, release_reason = 'retention_fixture'
      FROM membership_sources source
      WHERE source.id = ${membershipSourceId}
        AND binding.membership_provider_lineage_id = source.membership_provider_lineage_id
        AND binding.user_id = ${userId} AND binding.released_at IS NULL
      RETURNING binding.id
    )
    INSERT INTO membership_refund_attributions (
      membership_lineage_binding_id, membership_id, user_id, latest_change_id
    ) SELECT released.id, ${membershipId}, ${userId}, ${latestChangeId} FROM released`)
  return latestChangeId
}
