import { read } from '@data-stores/psql'
import type { EntityElectionConfig, ViewBaseElection } from './types.mts'

const electionReaders = [
  { table: 'posts', type: 'post_election', filter: ' AND deleted_at IS NULL' },
  { table: 'url_hostnames', type: 'hostname_election', filter: '' },
  { table: 'users', type: 'user_vouch_election', filter: '' },
] as const

export async function readElectionById<T extends ViewBaseElection>(
  config: EntityElectionConfig,
  entityId: string,
): Promise<T | null> {
  const reader = electionReaders.find(item => item.table === config.entityTable)
  if (!reader || Boolean(reader.filter) !== config.deletedAtFilter) {
    throw new Error(`Unsupported election entityTable: ${String(config.entityTable)}`)
  }
  const { rows } = await read<T>(
    `/* getElectionById */
      SELECT '${reader.type}' AS __entity_type, id, votes_score_net, votes_count_up, votes_count_down
      FROM ${reader.table}
      WHERE id = $1${reader.filter}`,
    [entityId],
  )
  return rows[0] ?? null
}
