import type { QueryOptions } from '@data-stores/psql/types'
import type { caches } from '@services/entity-cache/caches'
import { getProvenanceClients } from './clients.mts'
import {
  mapProvenanceFacts,
  type ProvenanceFacts,
  type ProvenanceFactsRow,
} from './provenance-facts.mts'

export type SourceRow = ProvenanceFactsRow & { created_via_oauth_client_id: string | null }
type Source = Pick<SourceRow, 'created_via' | 'created_via_oauth_client_id'>

// A transaction needs the joined row from its own snapshot. Cache fills skip that join so
// mutable names and verification never get copied into every entry created by the client.
export function createFactsReader(
  cache: typeof caches.post_provenance,
  load: (ids: string[], joinClient: boolean, options: QueryOptions) => Promise<SourceRow[]>,
) {
  const readSources = cache.cacheGetByAnyBatch<Source>(async ids => {
    const rows = await load(ids, false, { readOnly: false })
    const sources = new Map(
      rows.map(
        ({ id, created_via, created_via_oauth_client_id }) =>
          [id, { created_via, created_via_oauth_client_id }] as const,
      ),
    )
    return ids.map(id => sources.get(id) ?? null)
  })
  return async (
    ids: string[],
    options: QueryOptions = {},
  ): Promise<Map<string, ProvenanceFacts>> => {
    if (!ids.length) return new Map()
    if (options.query || options.client || options.readOnly === false)
      return mapProvenanceFacts(await load(ids, true, options))
    const sources = await readSources(ids)
    const clientIds = new Set(
      sources.flatMap(source =>
        source?.created_via_oauth_client_id ? [source.created_via_oauth_client_id] : [],
      ),
    )
    const clients = await getProvenanceClients([...clientIds])
    const facts = new Map<string, ProvenanceFacts>()
    sources.forEach((source, index) => {
      if (!source) return
      const clientId = source.created_via_oauth_client_id
      facts.set(ids[index]!, {
        created_via: source.created_via,
        client: clientId ? (clients.get(clientId) ?? null) : null,
      })
    })
    return facts
  }
}
