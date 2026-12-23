import { read } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { createFactsReader, type SourceRow } from './cached-facts.mts'
/** The creation channel and OAuth client of already-visible communities. */
export const getCommunityProvenanceFacts = createFactsReader(
  caches.community_provenance,
  async (ids, joinClient, options) => {
    const { rows } = await read<SourceRow>(
      `/* getCommunityProvenanceFacts */
    SELECT e.id, e.created_via, e.created_via_oauth_client_id, c.client_identifier AS client_id, c.client_name, c.metadata_url, c.verified_at
    FROM communities e
    LEFT JOIN oauth_clients c ON $2::boolean AND c.id = e.created_via_oauth_client_id
    WHERE e.id = ANY($1::uuid[])`,
      [ids, joinClient],
      options,
    )
    return rows
  },
)

/**
 * The creation channel and OAuth client of already-visible topics. The cached
 * topic read only returns live canonical topics, so a deleted or merged row is never labeled.
 */
export const getTopicProvenanceFacts = createFactsReader(
  caches.topic_provenance,
  async (ids, joinClient, options) => {
    const { rows } = await read<SourceRow>(
      `/* getTopicProvenanceFacts */
    SELECT e.id, e.created_via, e.created_via_oauth_client_id, c.client_identifier AS client_id, c.client_name, c.metadata_url, c.verified_at
    FROM topics e
    LEFT JOIN oauth_clients c ON $2::boolean AND c.id = e.created_via_oauth_client_id
    WHERE e.id = ANY($1::uuid[])
      AND e.deleted_at IS NULL
      AND e.merged_into_topic_id IS NULL`,
      [ids, joinClient],
      options,
    )
    return rows
  },
)

/** The creation channel and OAuth client of already-visible lists. */
export const getListProvenanceFacts = createFactsReader(
  caches.list_provenance,
  async (ids, joinClient, options) => {
    const { rows } = await read<SourceRow>(
      `/* getListProvenanceFacts */
    SELECT e.id, e.created_via, e.created_via_oauth_client_id, c.client_identifier AS client_id, c.client_name, c.metadata_url, c.verified_at
    FROM user_lists e
    LEFT JOIN oauth_clients c ON $2::boolean AND c.id = e.created_via_oauth_client_id
    WHERE e.id = ANY($1::uuid[])`,
      [ids, joinClient],
      options,
    )
    return rows
  },
)

/** The creation channel and OAuth client of already-visible RSS feeds. */
export const getRssFeedProvenanceFacts = createFactsReader(
  caches.rss_feed_provenance,
  async (ids, joinClient, options) => {
    const { rows } = await read<SourceRow>(
      `/* getRssFeedProvenanceFacts */
    SELECT e.id, e.created_via, e.created_via_oauth_client_id, c.client_identifier AS client_id, c.client_name, c.metadata_url, c.verified_at
    FROM rss_feeds e
    LEFT JOIN oauth_clients c ON $2::boolean AND c.id = e.created_via_oauth_client_id
    WHERE e.id = ANY($1::uuid[])`,
      [ids, joinClient],
      options,
    )
    return rows
  },
)
