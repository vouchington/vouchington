import type { TransactionQuery } from '@data-stores/psql'
import type { CreateTopicUpdates } from './types.mts'
import { prepareHostnameForOwnedMutation } from './resolve-hostname.mts'
import sql from 'sql-template-strings'

export async function prepareTopicHostnameCreation(
  creatorId: string,
  updates: CreateTopicUpdates,
  { query }: { query: TransactionQuery },
) {
  const { rows: revivalRows } = updates.source_topic_alias_id
    ? await query<{ id: string }>(sql`/* getTopicRevivalHostnameOwner */
        SELECT topic_id AS id FROM topic_aliases
        WHERE id = ${updates.source_topic_alias_id} AND topic_id IS NOT NULL
      `)
    : { rows: [] }
  const revivalIds = revivalRows.map(row => row.id)
  const hostnameId =
    updates.hostname !== undefined
      ? await prepareHostnameForOwnedMutation(creatorId, updates.hostname, query)
      : undefined

  return { hostnameId, revivalIds }
}
