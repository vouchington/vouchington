import { read, write } from '@data-stores/psql'

export async function insertTestCommunityFeed(
  feedId: string,
  communityId: string,
  userId: string,
): Promise<string> {
  const { rows } = await write<{ id: string }>(
    `/* insertTestCommunityFeed */
     INSERT INTO community_list_rss_feeds (rss_feed_id, community_id, added_by_id)
     VALUES ($1, $2, $3) RETURNING id`,
    [feedId, communityId, userId],
  )
  return rows[0]!.id
}

export async function insertTestFeedRequest(
  feedId: string,
  userId: string,
  url: string,
): Promise<string> {
  const { rows } = await write<{ id: string }>(
    `/* insertTestFeedRequest */
     INSERT INTO user_import_requests (rss_feed_id, user_id, input_value, entity_type, followed_at)
     VALUES ($1, $2, $3, 'rss_feed', CURRENT_TIMESTAMP) RETURNING id`,
    [feedId, userId, url],
  )
  return rows[0]!.id
}

export async function readTestCommunityFeed(id: string) {
  const { rows } = await read<{ id: string }>(
    '/* readTestCommunityFeed */ SELECT id FROM community_list_rss_feeds WHERE id = $1',
    [id],
  )
  return rows
}

export async function readTestFeedAside(id: string) {
  const { rows } = await read<{ id: string }>(
    '/* readTestFeedAside */ SELECT id FROM curated_aside_items WHERE id = $1',
    [id],
  )
  return rows
}

export async function readTestFeedRequest(id: string) {
  const { rows } = await read<{ id: string }>(
    '/* readTestFeedRequest */ SELECT id FROM user_import_requests WHERE id = $1',
    [id],
  )
  return rows
}

export async function readFeedSettingChangeIds(feedId: string) {
  const { rows } = await read<{ id: string }>(
    `/* readFeedSettingChangeIds */ SELECT id FROM rss_feed_setting_changes
     WHERE rss_feed_id = $1::uuid ORDER BY change_type, id DESC LIMIT 10`,
    [feedId],
  )
  return rows.map(row => row.id)
}

export function expectedFeedChildDelete(
  table: string,
  columns: string,
  feedId: string,
  ids: string[],
) {
  return {
    text: `/* hardDeleteRssFeedChildPage:deleteRows */
        DELETE FROM ${table}
        WHERE rss_feed_id = $1::uuid AND id = ANY($2::uuid[])
        RETURNING ${columns}`,
    values: [feedId, ids],
  }
}
