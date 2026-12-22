import { entityRelationMetadatum } from '@voucha/types/entities/entity-relations-metadata'
import { loadPostContributionAccess } from '@services/entity-relations/post-contribution-access'
import { entityRelationViewerFor } from '@services/users/entity-relation-viewer'
import type { PrivateUser } from '@services/users/types'
import { read } from '@data-stores/psql'
import { isUUID } from '@modules/utils'
import createError from 'http-errors'
import type { EntityRelationElectionTarget } from '@queues/vote-aggregation/enqueues/types-elections'
import { createEntityRelationElectionTarget, entityRelationElectionTables } from './target.mts'

const relationTableSelects = [...entityRelationElectionTables].map(
  (
    table,
    index,
  ) => `${index === 0 ? '' : 'SELECT '}'${table}'::text AS entity_relation, subject_id, object_id FROM "${table}"
      WHERE id = $1 AND deleted_at IS NULL`,
)

/**
 * Resolves a bare relation id from a route to its concrete election target. Routes cannot name
 * a relation table, so an id present in more than one election table is rejected with 409
 * rather than resolved to an arbitrary family. Deliberately uncached: caching the resolution
 * by bare id would recreate the ambiguous key.
 */
export async function resolveEntityRelationElectionTargetById(
  entityRelationId: string,
): Promise<EntityRelationElectionTarget | null> {
  return (await resolveRelationParticipants(entityRelationId))?.target ?? null
}

export async function resolveRelationParticipants(entityRelationId: string) {
  if (!isUUID(entityRelationId)) {
    throw createError(422, `Invalid entity relation ID: ${entityRelationId}`)
  }
  const { rows } = await read<{ entity_relation: string; subject_id: string; object_id: string }>(
    `/* resolveEntityRelationElectionTargetById */
    SELECT ${relationTableSelects.join('\n    UNION ALL\n    ')}
    LIMIT 2`,
    [entityRelationId],
  )
  if (rows.length > 1) {
    throw createError(409, 'Entity relation id is ambiguous across relation families')
  }
  const [row] = rows
  if (!row) return null
  const target = createEntityRelationElectionTarget(entityRelationId, row.entity_relation)
  const metadata = entityRelationMetadatum.find(item => item.table_name === target.relationTable)!
  const postIds: string[] = []
  if (metadata.subject_type === 'post') postIds.push(row.subject_id)
  if (metadata.object_type === 'post') postIds.push(row.object_id)
  return { target, postIds }
}

export async function assertRelationVoteAccess(user: PrivateUser, postIds: string[]) {
  if (!postIds.length) return
  // Voting requires direct visibility even for a subject author awaiting publication.
  await loadPostContributionAccess(entityRelationViewerFor(user), {
    subjectIds: [],
    objectIds: postIds,
  })
}
