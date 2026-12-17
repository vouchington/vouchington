import { getEntityRelationVoteTableIdentifier } from '@data-stores/psql/config-driven/utils/election-sql-identifiers'
import type { QueryExecutor } from '@data-stores/psql/types'
import { entityRelationMetadatum } from '@services/entity-relations/metadata'
import sql from 'sql-template-strings'

export type RelationVoteCandidate = {
  id: string
  entity_relation: string
  subject_id: string
  entity_relation_id: string
}

/** Merge bounded index pages from the fixed elected-relation catalog. */
export async function getRelationVoteCandidates(
  query: QueryExecutor,
  userId: string,
  batchSize: number,
): Promise<RelationVoteCandidate[]> {
  const families = entityRelationMetadatum.filter(metadata => metadata.election)
  if (families.length === 0) return []

  const statement = sql`/* deleteUserEntityRelationVotesBatch:candidates */ `
  families.forEach(({ table_name: family }, index) => {
    if (index > 0) statement.append(' UNION ALL ')
    statement.append(sql`(SELECT id, ${family}::elected_entity_relations AS entity_relation,
      subject_id, entity_relation_id FROM `)
    statement.append(getEntityRelationVoteTableIdentifier(family))
    statement.append(sql` WHERE user_id = ${userId} ORDER BY id LIMIT ${batchSize})`)
  })
  statement.append(sql` ORDER BY id LIMIT ${batchSize}`)
  const { rows } = await query<RelationVoteCandidate>(statement)
  return rows
}
