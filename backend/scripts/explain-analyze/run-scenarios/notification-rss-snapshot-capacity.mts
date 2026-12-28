import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { getRssFeedItemNotificationSnapshot } from '@services/notifications/reconcile-rss-feed-item-snapshot'
import sql from 'sql-template-strings'
import type { BeforeExplain } from '../capture-input.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

export async function runNotificationRssSnapshotCapacity(): Promise<void> {
  const cohort = `explain-notification-snapshot-${randomUUID()}`
  const url = `https://seed-host-0.example.com/${cohort}.xml`
  const hostnameId = seedUuid(0, '02')
  await using transaction = await beginTransaction()
  const { rows: enabledFeeds } = await transaction<{
    id: string
  }>(sql`/* readExplainRssSnapshotVisibleFeeds */
    SELECT id FROM rss_feeds
    WHERE id = ANY(${Array.from({ length: 4 }, (_, index) => seedUuid(2200 + index, '08'))}::uuid[])
      AND is_enabled AND is_discoverable AND deleted_at IS NULL
    ORDER BY id`)
  assert.equal(enabledFeeds.length, 4)
  const {
    rows: [disabled],
  } = await transaction<{
    id: string
    url_id: string
  }>(sql`/* seedExplainRssSnapshotDisabledFeed */
    WITH owner AS (
      INSERT INTO topics (name, slug, created_via, gemini_embedding_2_content_sha256)
      VALUES (${cohort}, ${cohort}, 'system', decode(repeat('00', 32), 'hex')) RETURNING id
    ), feed_url AS (
      INSERT INTO urls (url, hostname_id, search_params)
      VALUES (${url}, ${hostnameId}, '{}'::jsonb) RETURNING id
    )
    INSERT INTO rss_feeds (rss_feed_url_id, topic_id, title, created_via)
    SELECT feed_url.id, owner.id, ${cohort}, 'system' FROM feed_url CROSS JOIN owner
    RETURNING id, rss_feed_url_id AS url_id`)
  assert.ok(disabled)
  const { rows: items } = await transaction<{ id: string; guid: string }>(
    sql`/* seedExplainRssSnapshotItems */
    WITH identities AS (
      INSERT INTO rss_feed_item_guids (url_hostname_id, guid)
      SELECT ${hostnameId}, ${cohort} || '-' || state
      FROM unnest(ARRAY['visible', 'hidden', 'orphan']) input(state)
      RETURNING id, guid
    ), inserted_items AS (
      INSERT INTO rss_feed_items (id, url_id, data, gemini_embedding_2_content_sha256)
      SELECT id, ${disabled.url_id}, '{}'::jsonb, decode(repeat('00', 32), 'hex')
      FROM identities
      RETURNING id
    )
    SELECT inserted_items.id, identities.guid FROM inserted_items JOIN identities USING (id)`,
  )
  const visibleItem = items.find(item => item.guid.endsWith('-visible'))
  const hiddenItem = items.find(item => item.guid.endsWith('-hidden'))
  const orphanItem = items.find(item => item.guid.endsWith('-orphan'))
  assert.ok(visibleItem && hiddenItem && orphanItem)
  const sourceIds = [disabled.id, ...enabledFeeds.map(feed => feed.id)]
  await transaction(sql`/* seedExplainRssSnapshotSources */
    INSERT INTO rss_feed_item_sources (rss_feed_id, rss_feed_item_id, created_at, published_at)
    SELECT source.id, ${visibleItem.id}::uuid,
      TIMESTAMPTZ '2025-01-01' + source.ordinal * INTERVAL '1 minute', now()
    FROM unnest(${sourceIds}::uuid[]) WITH ORDINALITY AS source(id, ordinal)
    UNION ALL
    SELECT ${disabled.id}::uuid, ${hiddenItem.id}::uuid, TIMESTAMPTZ '2025-01-01', now()`)

  const captureSnapshot = async (
    scenario: string,
    beforeExplain?: BeforeExplain,
  ): Promise<void> => {
    registerScenarioContract(scenario, {
      allowEmptyResult: true,
      expectations: [
        { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 1 },
        { kind: 'maxProcessedRows', relation: 'rss_feed_item_sources', max: sourceIds.length * 2 },
        { kind: 'maxProcessedRows', relation: 'rss_feeds', max: sourceIds.length },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        assert.deepEqual(
          await getRssFeedItemNotificationSnapshot(visibleItem.id, { query: transaction }),
          {
            rss_feed_item_id: visibleItem.id,
            url,
            deleted_at: null,
            is_content_eligible: true,
          },
        )
        assert.deepEqual(
          await getRssFeedItemNotificationSnapshot(hiddenItem.id, { query: transaction }),
          {
            rss_feed_item_id: hiddenItem.id,
            url,
            deleted_at: null,
            is_content_eligible: false,
          },
        )
        assert.equal(
          await getRssFeedItemNotificationSnapshot(orphanItem.id, { query: transaction }),
          null,
        )
      },
      undefined,
      'getRssFeedItemNotificationSnapshot',
      { transaction, beforeExplain },
    )
  }
  await captureSnapshot('notification-rss-reconciliation-snapshot')
  // A rebuilt database loads its feeds before autovacuum first analyzes them. Clear before every
  // EXPLAIN because the runner analyzes tables between passes. The clear rolls back with this
  // transaction.
  await captureSnapshot('notification-rss-reconciliation-snapshot-no-statistics', async () => {
    await transaction(sql`/* clearExplainRssSnapshotStatistics */
      SELECT pg_clear_relation_stats(namespace.nspname, relation.relname),
        pg_clear_attribute_stats(namespace.nspname, relation.relname, attribute.attname, false)
      FROM pg_class relation
      JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
      JOIN pg_attribute attribute ON attribute.attrelid = relation.oid
      WHERE relation.oid = ANY(${['rss_feed_items', 'rss_feed_items_default', 'rss_feed_item_sources', 'rss_feeds', 'urls']}::regclass[])
        AND attribute.attnum > 0 AND NOT attribute.attisdropped`)
  })
}
