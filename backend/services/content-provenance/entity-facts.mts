import { read } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { createFactsReader, type SourceRow } from './cached-facts.mts'
import type { QueryOptions } from '@data-stores/psql/types'
import {
  mapProvenanceFacts,
  type ProvenanceFacts,
  type ProvenanceFactsRow,
} from './provenance-facts.mts'

type FactsByEntityId = Map<string, ProvenanceFacts>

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

/** The creation channel and OAuth client of already-visible lists, in one query. */
export async function getListProvenanceFacts(
  listIds: string[],
  options: QueryOptions = {},
): Promise<FactsByEntityId> {
  if (listIds.length === 0) return new Map()
  const { rows } = await read<ProvenanceFactsRow>(
    `/* getListProvenanceFacts */
    SELECT e.id, e.created_via, c.client_identifier AS client_id, c.client_name, c.metadata_url, c.verified_at
    FROM user_lists e
    LEFT JOIN oauth_clients c ON c.id = e.created_via_oauth_client_id
    WHERE e.id = ANY($1::uuid[])`,
    [listIds],
    options,
  )
  return mapProvenanceFacts(rows)
}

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
