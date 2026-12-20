import { read } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { createFactsReader, type SourceRow } from './cached-facts.mts'
import type { ProvenanceFacts } from './provenance-facts.mts'
export type PostProvenanceFacts = ProvenanceFacts

export const getPostProvenanceFacts = createFactsReader(
  caches.post_provenance,
  async (ids, joinClient, options) => {
    const { rows } = await read<SourceRow>(
      `/* getPostProvenanceFacts */
    SELECT p.id, p.created_via, p.created_via_oauth_client_id, c.client_identifier AS client_id, c.client_name, c.metadata_url, c.verified_at
    FROM posts p
    LEFT JOIN oauth_clients c ON $2::boolean AND c.id = p.created_via_oauth_client_id
    WHERE p.id = ANY($1::uuid[])`,
      [ids, joinClient],
      options,
    )
    return rows
  },
)
