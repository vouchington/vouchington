import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import type { ProvenanceClient } from './resolve-public-provenance-label.mts'

// Keep mutable client facts separate so a verification or rename evicts one key, regardless
// of how many posts, topics, communities or feeds the app has created.
const readClients = caches.provenance_clients.cacheGetByAnyBatch<ProvenanceClient>(async ids => {
  const { rows } = await write<ProvenanceClient & { id: string }>(
    `/* getProvenanceClients */
     SELECT id, client_identifier AS client_id, client_name, metadata_url, verified_at
     FROM oauth_clients WHERE id = ANY($1::uuid[])`,
    [ids],
  )
  const clients = new Map(rows.map(({ id, ...client }) => [id, client]))
  return ids.map(id => clients.get(id) ?? null)
})

export async function getProvenanceClients(ids: string[]): Promise<Map<string, ProvenanceClient>> {
  const clients = await readClients(ids)
  return new Map(
    clients.flatMap((client, index) => (client ? [[ids[index]!, client] as const] : [])),
  )
}
