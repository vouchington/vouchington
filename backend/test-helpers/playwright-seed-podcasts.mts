import type { TransactionQuery } from '@data-stores/psql'
import { registerRssCategoryIdentities } from '../services/rss-feed-items/category-identities.mts'
import { PLAYWRIGHT_PODCAST_COVER_URL } from '../../lambdas/test-helpers/playwright-image-urls.mts'

export const PLAYWRIGHT_PODCAST_TOPIC_SLUG = 'playwright-podcast-show'
export const PLAYWRIGHT_PODCAST_CATEGORY_SLUG = 'business-pw-podcast'
export const PLAYWRIGHT_PODCAST_EPISODE_ID = '019c64e6-f8e0-7000-8000-000000000009'
// The .example.com host does not resolve; specs intercept /\.example\.com\/.*\.mp3$/.
export const PLAYWRIGHT_PODCAST_HOSTNAME = 'podcast-pw.example.com'

const HOSTNAME_ID = '019c64e6-f8e0-7000-8000-000000000001'
const SHOW_TOPIC_ID = '019c64e6-f8e0-7000-8000-000000000002'
const CATEGORY_TOPIC_ID = '019c64e6-f8e0-7000-8000-000000000003'
const FEED_URL_ID = '019c64e6-f8e0-7000-8000-000000000004'
const EPISODE_URL_ID = '019c64e6-f8e0-7000-8000-000000000005'
const RSS_FEED_ID = '019c64e6-f8e0-7000-8000-000000000006'
const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'
const ENCLOSURE_URL = `https://${PLAYWRIGHT_PODCAST_HOSTNAME}/episode-1.mp3`
const EPISODE_DATA = JSON.stringify({
  title: 'Test Episode 1 - Playwright',
  link: `https://${PLAYWRIGHT_PODCAST_HOSTNAME}/episode-1`,
  contentSnippet: 'A test podcast episode for Playwright tests.',
  media_type: 'audio',
  enclosure_url: ENCLOSURE_URL,
  enclosure_type: 'audio/mpeg',
  duration_seconds: 1800,
})

/**
 * Seed one podcast show with a category and an audio episode. Global setup runs this before it
 * clears the anonymous search caches, so the cached /podcasts list always includes the show.
 * Safe to re-seed: every statement is idempotent.
 */
export async function seedPlaywrightPodcastData(query: TransactionQuery): Promise<void> {
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO url_hostnames (id, hostname) VALUES ($1, $2) ON CONFLICT (hostname) DO NOTHING`,
    [HOSTNAME_ID, PLAYWRIGHT_PODCAST_HOSTNAME],
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO topics (id, created_via, name, slug, topic_type, created_by_id, gemini_embedding_2_content_sha256)
     VALUES
       ($1, 'system', 'Playwright Podcast Show', $2, 'rss_feed', $4, decode(repeat('00', 31) || 'b1', 'hex')),
       ($3, 'system', 'Business', $5, 'topic', $4, decode(repeat('00', 31) || 'b2', 'hex'))
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, slug = EXCLUDED.slug, topic_type = EXCLUDED.topic_type`,
    [
      SHOW_TOPIC_ID,
      PLAYWRIGHT_PODCAST_TOPIC_SLUG,
      CATEGORY_TOPIC_ID,
      TEST_USER_ID,
      PLAYWRIGHT_PODCAST_CATEGORY_SLUG,
    ],
  )
  // Mirrors setTopicHostnameLink: the topic's primary hostname, the hostname's owner, and the
  // public introduction timestamp that updateTopicHostnameId sets.
  await query(`/* seedPlaywrightPodcastData */ UPDATE topics SET hostname_id = $2 WHERE id = $1`, [
    SHOW_TOPIC_ID,
    HOSTNAME_ID,
  ])
  await query(
    `/* seedPlaywrightPodcastData */ UPDATE url_hostnames
     SET topic_id = $2, publicly_introduced_at = COALESCE(publicly_introduced_at, CURRENT_TIMESTAMP)
     WHERE id = $1`,
    [HOSTNAME_ID, SHOW_TOPIC_ID],
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO urls (id, url, hostname_id, pathname, search_params)
     VALUES
       ($1, $3, $2, '/podcast.xml', '{}'::JSONB),
       ($4, $5, $2, '/episode-1', '{}'::JSONB)
     ON CONFLICT (url) DO UPDATE SET hostname_id = EXCLUDED.hostname_id`,
    [
      FEED_URL_ID,
      HOSTNAME_ID,
      `https://${PLAYWRIGHT_PODCAST_HOSTNAME}/podcast.xml`,
      EPISODE_URL_ID,
      `https://${PLAYWRIGHT_PODCAST_HOSTNAME}/episode-1`,
    ],
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO rss_feeds (id, created_via, rss_feed_url_id, topic_id, title, feed_type)
     VALUES ($1, 'system', $2, $3, 'Playwright Podcast Show', 'podcast')
     ON CONFLICT (rss_feed_url_id) WHERE deleted_at IS NULL DO UPDATE SET
       id = EXCLUDED.id, topic_id = EXCLUDED.topic_id, title = EXCLUDED.title,
       feed_type = EXCLUDED.feed_type, deleted_at = NULL`,
    [RSS_FEED_ID, FEED_URL_ID, SHOW_TOPIC_ID],
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO rss_feed_setting_changes (change_type, rss_feed_id, is_enabled, reason)
     SELECT changes.change_type, $1::uuid, TRUE, 'playwright seed current state'
     FROM (VALUES ('enablement'::rss_feed_setting_change_types), ('discoverability'::rss_feed_setting_change_types)) AS changes(change_type)
     WHERE NOT EXISTS (
       SELECT 1 FROM rss_feed_setting_changes existing
       WHERE existing.rss_feed_id = $1::uuid AND existing.change_type = changes.change_type
     )`,
    [RSS_FEED_ID],
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO podcast_shows (rss_feed_id, itunes_author, cover_art_url, is_explicit, itunes_type, description)
     VALUES ($1, 'Test Podcast Author', $2, TRUE, 'episodic', 'A test podcast about interesting topics for Playwright test coverage.')
     ON CONFLICT (rss_feed_id) DO UPDATE SET
       itunes_author = EXCLUDED.itunes_author, cover_art_url = EXCLUDED.cover_art_url,
       is_explicit = EXCLUDED.is_explicit, itunes_type = EXCLUDED.itunes_type,
       description = EXCLUDED.description`,
    [RSS_FEED_ID, PLAYWRIGHT_PODCAST_COVER_URL],
  )
  await registerRssCategoryIdentities(
    [PLAYWRIGHT_PODCAST_CATEGORY_SLUG, 'news', PLAYWRIGHT_PODCAST_TOPIC_SLUG],
    query,
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO rss_feed_categories (rss_feed_id, category_identity_id, topic_id)
     SELECT $1::uuid, identity.id, input.topic_id
     FROM (VALUES ($2::text, $3::uuid), ('news', NULL::uuid)) AS input(category_text, topic_id)
     JOIN rss_category_identities identity ON identity.category_text = input.category_text
     ON CONFLICT DO NOTHING`,
    [RSS_FEED_ID, PLAYWRIGHT_PODCAST_CATEGORY_SLUG, CATEGORY_TOPIC_ID],
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO media_types (mime_type) VALUES ('audio/mpeg') ON CONFLICT (mime_type) DO NOTHING`,
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO rss_feed_item_guids (id, url_hostname_id, guid)
     VALUES ($1, $2, 'guid-podcast-pw-1')
     ON CONFLICT (url_hostname_id, guid) DO NOTHING`,
    [PLAYWRIGHT_PODCAST_EPISODE_ID, HOSTNAME_ID],
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO rss_feed_items (
       id, url_id, data, gemini_embedding_2_content_sha256,
       media_type, enclosure_url, enclosure_media_type_id, duration_seconds
     )
     SELECT guid.id, $2::uuid, $3::jsonb, decode(repeat('00', 31) || 'b3', 'hex'),
       'audio'::rss_feed_item_media_types, $4::text, (SELECT id FROM media_types WHERE mime_type = 'audio/mpeg'), 1800
     FROM rss_feed_item_guids guid
     WHERE guid.url_hostname_id = $1::uuid AND guid.guid = 'guid-podcast-pw-1'
     ON CONFLICT (id) DO UPDATE SET
       url_id = EXCLUDED.url_id, data = EXCLUDED.data, media_type = EXCLUDED.media_type,
       enclosure_url = EXCLUDED.enclosure_url,
       enclosure_media_type_id = EXCLUDED.enclosure_media_type_id,
       duration_seconds = EXCLUDED.duration_seconds, deleted_at = NULL`,
    [HOSTNAME_ID, EPISODE_URL_ID, EPISODE_DATA, ENCLOSURE_URL],
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO rss_feed_item_sources (rss_feed_id, rss_feed_item_id, published_at)
     VALUES ($1, $2, (SELECT published_at FROM rss_feed_items WHERE id = $2))
     ON CONFLICT DO NOTHING`,
    [RSS_FEED_ID, PLAYWRIGHT_PODCAST_EPISODE_ID],
  )
  await query(
    `/* seedPlaywrightPodcastData */ INSERT INTO rss_feed_item_categories (rss_feed_item_id, category_identity_id, category_text, topic_id)
     SELECT $1::uuid, identity.id, $2::text, $3::uuid
     FROM rss_category_identities identity WHERE identity.category_text = $2::text
     ON CONFLICT DO NOTHING`,
    [PLAYWRIGHT_PODCAST_EPISODE_ID, PLAYWRIGHT_PODCAST_TOPIC_SLUG, SHOW_TOPIC_ID],
  )
}

export const PLAYWRIGHT_PODCAST_SEED_ASSERTION = {
  name: 'podcast show fixture',
  query: `
    SELECT 1
    FROM podcast_shows
    JOIN rss_feeds ON rss_feeds.id = podcast_shows.rss_feed_id
    JOIN topics ON topics.id = rss_feeds.topic_id
    JOIN rss_feed_item_sources ON rss_feed_item_sources.rss_feed_id = rss_feeds.id
    WHERE topics.slug = '${PLAYWRIGHT_PODCAST_TOPIC_SLUG}'
      AND rss_feeds.deleted_at IS NULL
      AND rss_feed_item_sources.rss_feed_item_id = '${PLAYWRIGHT_PODCAST_EPISODE_ID}'
    LIMIT 1
  `,
}
