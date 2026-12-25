import type { RssFeedItemWithHash } from './upsert-prepare.mts'

export const upsertRssFeedItemsBody = `
      INSERT INTO rss_feed_items (
        id,
        url_id,
        data,
        gemini_embedding_2_content_sha256,
        media_type,
        enclosure_url,
        enclosure_media_type_id,
        enclosure_length,
        duration_seconds,
        thumbnail_url,
        video_id,
        video_platform, playback, source_sha256
      )
      SELECT
        input.id,
        input.url_id,
        input.data,
        input.gemini_embedding_2_content_sha256,
        input.media_type,
        input.enclosure_url,
        input.enclosure_media_type_id,
        input.enclosure_length,
        input.duration_seconds,
        input.thumbnail_url,
        input.video_id,
        input.video_platform, input.playback, input.source_sha256
      FROM unnest(
        $1::uuid[], $2::uuid[], $3::jsonb[], $4::bytea[], $5::rss_feed_item_media_types[],
        $6::text[], $7::bigint[], $8::bigint[], $9::integer[], $10::text[], $11::text[], $12::text[], $13::rss_playback_types[], $14::bytea[]
      ) AS input(
        id, url_id, data, gemini_embedding_2_content_sha256, media_type,
        enclosure_url, enclosure_media_type_id, enclosure_length, duration_seconds, thumbnail_url,
        video_id, video_platform, playback, source_sha256
      )
      WHERE (SELECT fn_register_retained_rss_feed_item_batch($1::uuid[]))
      ORDER BY input.id
      ON CONFLICT (id)
      DO UPDATE SET
        url_id = EXCLUDED.url_id,
        data = EXCLUDED.data,
        gemini_embedding_2_content_sha256 = EXCLUDED.gemini_embedding_2_content_sha256,
        media_type = EXCLUDED.media_type,
        enclosure_url = EXCLUDED.enclosure_url,
        enclosure_media_type_id = EXCLUDED.enclosure_media_type_id,
        enclosure_length = EXCLUDED.enclosure_length,
        duration_seconds = EXCLUDED.duration_seconds,
        thumbnail_url = EXCLUDED.thumbnail_url,
        video_id = EXCLUDED.video_id,
        video_platform = EXCLUDED.video_platform,
        playback = EXCLUDED.playback,
        source_sha256 = EXCLUDED.source_sha256,
        deleted_at = NULL
      RETURNING id,
                url_id,
                story_id,
                CASE WHEN old.deleted_at IS NULL THEN old.url_id END AS previous_url_id,
                (gemini_embedding_2_embedding IS NOT NULL) AS has_embedding,
                published_at
    `

export function buildUpsertRssFeedItemsQuery(
  identityIdsByGuid: ReadonlyMap<string, string>,
  itemsToUpsert: RssFeedItemWithHash[],
  mediaTypeIds: ReadonlyMap<string, string | null>,
) {
  return {
    text: `/* upsertRssFeedItems */${upsertRssFeedItemsBody}`,
    values: buildUpsertRssFeedItemsValues(identityIdsByGuid, itemsToUpsert, mediaTypeIds),
  }
}

export function buildUpsertRssFeedItemsValues(
  identityIdsByGuid: ReadonlyMap<string, string>,
  itemsToUpsert: RssFeedItemWithHash[],
  mediaTypeIds: ReadonlyMap<string, string | null>,
) {
  const rows = itemsToUpsert
    .map(item => ({ id: identityIdsByGuid.get(item.feedItem.guid)!, item }))
    .toSorted((left, right) => left.id.localeCompare(right.id))
  return [
    rows.map(row => row.id),
    rows.map(row => row.item.url_id),
    rows.map(row => JSON.stringify(row.item.feedItem)),
    rows.map(row => row.item.content_sha256),
    rows.map(row => row.item.feedItem.media_type ?? 'article'),
    rows.map(row => row.item.feedItem.enclosure_url ?? null),
    rows.map(
      row => mediaTypeIds.get(row.item.feedItem.enclosure_type?.trim().toLowerCase() ?? '') ?? null,
    ),
    rows.map(row => row.item.feedItem.enclosure_length ?? null),
    rows.map(row => row.item.feedItem.duration_seconds ?? null),
    rows.map(row => row.item.feedItem.thumbnail_url ?? null),
    rows.map(row => row.item.feedItem.video_id ?? null),
    rows.map(row => row.item.feedItem.video_platform ?? null),
    rows.map(row => row.item.playback),
    rows.map(row => row.item.source_sha256),
  ]
}
