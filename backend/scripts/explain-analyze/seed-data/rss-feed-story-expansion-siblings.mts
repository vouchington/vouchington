import type { TransactionQuery } from '@data-stores/psql'
import {
  contentHash,
  FEED_URL_COUNT,
  ITEM_URL_POOL,
  postSeedTimestampMs,
  seedUuid,
} from './common.mts'

export const RSS_FEED_STORY_SIBLINGS_STORY_ID = seedUuid(200_002, '17')
/** The matched item plus three followed siblings (the expansion's K at its default). */
export const RSS_FEED_STORY_SIBLINGS_ITEM_COUNT = 4

const URL_ID_PREFIX = seedUuid(FEED_URL_COUNT, '03').slice(0, -12)
const URL_HOSTNAME_PREFIX = seedUuid(0, '02').slice(0, -12)
const RSS_FEED_PREFIX = seedUuid(0, '08').slice(0, -12)
const TOPIC_PREFIX = seedUuid(0, '04').slice(0, -12)

/**
 * Four members of one story on the first source (followed by the story-expansion viewer), published
 * one microsecond apart in the last millisecond before `postSeedTimestampMs(0) - 30 s`, just after
 * the weekly cohort's newest item. Only an item published inside that three-microsecond span could
 * sort between them in the feed's `published_at DESC, id DESC` walk, and the other seeds date
 * items in whole minutes from the anchor or at millisecond precision (`Date.now()` offsets), so the
 * four are consecutive rows of the walk however the rest of the seed falls. The scenario starts its
 * page at a cursor at the newest member, so the window's first four rows are these. They take the
 * last URLs of the item URL pool, which the URL embed capacity scenario (the first 60 pool URLs)
 * does not read, so its "current item per URL" check is undisturbed.
 */
export async function seedRssFeedStoryExpansionSiblings(query: TransactionQuery): Promise<void> {
  const anchor = new Date(postSeedTimestampMs(0)).toISOString()
  await query(
    `/* seedRssFeedStoryExpansionSiblings.story */
      INSERT INTO stories (id, title) VALUES ($1, 'EXPLAIN RSS story expansion siblings')
      ON CONFLICT (id) DO NOTHING`,
    [RSS_FEED_STORY_SIBLINGS_STORY_ID],
  )
  await query(
    `/* seedRssFeedStoryExpansionSiblings.identities */
      INSERT INTO rss_feed_item_guids (url_hostname_id, guid)
      SELECT ($2 || lpad(to_hex(0), 12, '0'))::uuid, 'seed-story-sibling-item-' || series::text
      FROM generate_series(0, $1 - 1) AS series
      ON CONFLICT (url_hostname_id, guid) DO NOTHING`,
    [RSS_FEED_STORY_SIBLINGS_ITEM_COUNT, URL_HOSTNAME_PREFIX],
  )
  await query(
    `/* seedRssFeedStoryExpansionSiblings.items */
      INSERT INTO rss_feed_items (id, url_id, story_id, data, gemini_embedding_2_content_sha256)
      SELECT ids.id,
        ($2 || lpad(to_hex($3::integer + $4::integer - 1 - series), 12, '0'))::uuid,
        $5::uuid,
        jsonb_build_object(
          'title', 'Story expansion sibling ' || series::text,
          'link', 'https://example.com/rss-story-sibling-' || series::text,
          'isoDate', to_char(
            ($6::timestamptz - INTERVAL '30 seconds' - (1 + series) * INTERVAL '1 microsecond')
              AT TIME ZONE 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
          )
        ),
        $7
      FROM generate_series(0, $1 - 1) AS series
      JOIN rss_feed_item_guids ids
        ON ids.url_hostname_id = ($8 || lpad(to_hex(0), 12, '0'))::uuid
       AND ids.guid = 'seed-story-sibling-item-' || series::text
      ON CONFLICT (id) DO NOTHING`,
    [
      RSS_FEED_STORY_SIBLINGS_ITEM_COUNT,
      URL_ID_PREFIX,
      FEED_URL_COUNT,
      ITEM_URL_POOL,
      RSS_FEED_STORY_SIBLINGS_STORY_ID,
      anchor,
      contentHash('rss-story-expansion-siblings'),
      URL_HOSTNAME_PREFIX,
    ],
  )
  await query(
    `/* seedRssFeedStoryExpansionSiblings.sources */
      INSERT INTO rss_feed_item_sources (rss_feed_id, rss_feed_item_id, published_at)
      SELECT ($2 || lpad(to_hex(0), 12, '0'))::uuid, ids.id, items.published_at
      FROM generate_series(0, $1 - 1) AS series
      JOIN rss_feed_item_guids ids
        ON ids.url_hostname_id = ($3 || lpad(to_hex(0), 12, '0'))::uuid
       AND ids.guid = 'seed-story-sibling-item-' || series::text
      JOIN rss_feed_items items ON items.id = ids.id
      ON CONFLICT DO NOTHING`,
    [RSS_FEED_STORY_SIBLINGS_ITEM_COUNT, RSS_FEED_PREFIX, URL_HOSTNAME_PREFIX],
  )
  await query(
    `/* seedRssFeedStoryExpansionSiblings.categories */
      INSERT INTO rss_feed_item_categories
        (rss_feed_item_id, category_identity_id, category_text, topic_id)
      SELECT ids.id, identity.id, identity.category_text, ($2 || lpad(to_hex(0), 12, '0'))::uuid
      FROM generate_series(0, $1 - 1) AS series
      JOIN rss_feed_item_guids ids
        ON ids.url_hostname_id = ($3 || lpad(to_hex(0), 12, '0'))::uuid
       AND ids.guid = 'seed-story-sibling-item-' || series::text
      JOIN rss_category_identities identity ON identity.category_text = 'seed-category-0'
      ON CONFLICT DO NOTHING`,
    [RSS_FEED_STORY_SIBLINGS_ITEM_COUNT, TOPIC_PREFIX, URL_HOSTNAME_PREFIX],
  )
}
