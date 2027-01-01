import { reconciliationCursorValues, reportingCandidateUnion } from './reporting-candidates.mts'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getMinUuidv7ForDate } from '@modules/utils'
import type * as Types from './types.mts'

export async function readEntityReconciliationPage(
  window: Types.EntityReconciliationWindow,
  after: Types.EntityReconciliationCandidate | undefined,
  limit: number,
) {
  const firstRevisionId = getMinUuidv7ForDate(window.start)
  const afterLastRevisionId = getMinUuidv7ForDate(new Date(window.end.getTime() + 1))
  // Every row after the cursor changed at or after its millisecond, so each page can start its
  // index ranges there instead of filtering the window from its start again.
  const scanStart = after
    ? new Date(Math.max(window.start.getTime(), Number(BigInt(after.changedAtEpochUs) / 1000n)))
    : window.start
  const firstScanId = getMinUuidv7ForDate(scanStart)
  const cursor = reconciliationCursorValues(after)
  const statement = sql`/* readEntityReconciliationPage */
      SELECT entity_type, entity_id, changed_at_epoch_us, change_id, details
      FROM (
        (SELECT * FROM (
        SELECT 'user'::text AS entity_type, id::text AS entity_id,
          floor(extract(epoch FROM updated_at) * 1000000)::text AS changed_at_epoch_us,
          NULL::text AS change_id,
          jsonb_build_object('referrerId', referrer_user_id,
            'createdInWindow', id >= ${firstRevisionId} AND id < ${afterLastRevisionId}) AS details,
          updated_at AS changed_at
        FROM users
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end} AND deleted_at IS NULL
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'topic', id::text, floor(extract(epoch FROM updated_at) * 1000000)::text,
          NULL::text, NULL::jsonb, updated_at
        FROM topics
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end}
          AND deleted_at IS NULL AND merged_into_topic_id IS NULL
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT CASE revision_type
            WHEN 'create' THEN 'post_created'
            WHEN 'update' THEN 'post_updated'
            WHEN 'delete' THEN 'post_deleted'
          END,
          post_id::text,
          floor(extract(epoch FROM created_at) * 1000000)::text,
          id::text, jsonb_build_object('changes', changes), created_at
        FROM post_revisions
        WHERE id >= ${firstScanId} AND id < ${afterLastRevisionId}
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, entity_type, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'image', id::text, floor(extract(epoch FROM updated_at) * 1000000)::text,
          NULL::text, NULL::jsonb, updated_at
        FROM images
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end}
          AND deleted_at IS NULL AND upload_completed_at IS NOT NULL
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'profile_link', id::text, floor(extract(epoch FROM updated_at) * 1000000)::text,
          NULL::text, NULL::jsonb, updated_at
        FROM user_profile_links
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end} AND image_id IS NOT NULL
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'url', id::text, floor(extract(epoch FROM updated_at) * 1000000)::text,
          NULL::text, NULL::jsonb, updated_at
        FROM urls
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end}
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        WITH raw_community_candidates AS MATERIALIZED (
          SELECT id, xmin::text AS row_xmin, updated_at FROM communities WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end}
            AND (updated_at, id::text, 'community'::text, true, ''::text) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
          ORDER BY updated_at, id::text LIMIT ${limit})
        SELECT 'community', community.id::text, floor(extract(epoch FROM community.updated_at) * 1000000)::text, NULL::text, jsonb_build_object(
            'xmin', community.row_xmin, 'updatedAt', community.updated_at::text,
            'upperBoundMembershipId', (
              SELECT member.id FROM community_members member
              WHERE member.community_id = community.id AND member.removed_at IS NULL
              ORDER BY member.id DESC LIMIT 1
            )
          ), community.updated_at
        FROM raw_community_candidates community
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at))
        UNION ALL
        (SELECT * FROM (
        SELECT 'rss_feed_item', id::text, floor(extract(epoch FROM updated_at) * 1000000)::text,
          NULL::text, NULL::jsonb, updated_at
        FROM rss_feed_items
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end} AND deleted_at IS NULL
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'api_key', id::text, floor(extract(epoch FROM updated_at) * 1000000)::text,
          NULL::text, NULL::jsonb, updated_at
        FROM api_keys
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end} AND revoked_at IS NULL
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'blocklisted_domain', domain, floor(extract(epoch FROM updated_at) * 1000000)::text,
          source_id::text, NULL::jsonb, updated_at
        FROM blocklisted_domains
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end}
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'embedding', encode(content_sha256, 'hex'), floor(extract(epoch FROM updated_at) * 1000000)::text,
          NULL::text, NULL::jsonb, updated_at
        FROM gemini_embedding_2_embeddings
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end}
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'post_slug', post_id::text, floor(extract(epoch FROM updated_at) * 1000000)::text,
          slug, NULL::jsonb, updated_at
        FROM post_slugs
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end}
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'url_hostname', id::text, floor(extract(epoch FROM updated_at) * 1000000)::text,
          NULL::text, NULL::jsonb, updated_at
        FROM url_hostnames
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end}
          AND is_blocked
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'url_hostname', id::text, floor(extract(epoch FROM updated_at) * 1000000)::text,
          NULL::text, NULL::jsonb, updated_at
        FROM url_hostnames
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end}
          AND NOT is_crawlable AND NOT is_blocked
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
        UNION ALL
        (SELECT * FROM (
        SELECT 'topic_alias', id::text, floor(extract(epoch FROM updated_at) * 1000000)::text,
          NULL::text, NULL::jsonb, updated_at
        FROM topic_aliases
        WHERE updated_at >= ${scanStart} AND updated_at <= ${window.end}
        ) repair_source(entity_type, entity_id, changed_at_epoch_us, change_id, details, changed_at)
        WHERE (changed_at, entity_id, entity_type, change_id IS NULL, COALESCE(change_id, '')) > (COALESCE(to_timestamp(floor(${cursor.changedAtEpochUs}::numeric / 1000000)::double precision) + (${cursor.changedAtEpochUs}::numeric % 1000000)::double precision * INTERVAL '1 microsecond', '-infinity'::timestamptz), ${cursor.entityId}::text, ${cursor.entityType}::text, ${cursor.hasNoChangeId}, ${cursor.changeId}::text)
        ORDER BY changed_at, entity_id, change_id
        LIMIT ${limit})
    `
  statement.append(reportingCandidateUnion({ start: scanStart, end: window.end }, after, limit))
  statement.append(
    sql`) candidates ORDER BY changed_at, entity_id, entity_type, change_id LIMIT ${limit}`,
  )
  return (await read<Types.EntityReconciliationRow>(statement)).rows
}
