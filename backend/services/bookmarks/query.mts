import type { QueryOptions } from '@data-stores/psql/types'
import type { EntityRelationEntityType } from '@services/entity-relations/config'
import {
  entityRelationMetadatum,
  type EntityRelationMetadata,
} from '@services/entity-relations/metadata'
import { read } from '@data-stores/psql'

type BookmarkRow = { object_id: string; _bookmark_type: string; group_index: number }
type BookmarkRelation = Pick<EntityRelationMetadata, 'table_name' | 'predicate'>

export type BookmarkRelationPlan = {
  groupIndex: number
  entityTypeName: EntityRelationEntityType
  relations: BookmarkRelation[]
  objectIds: string[]
}

export async function queryBookmarkGroupsForRelationPlans(
  userId: string,
  plans: BookmarkRelationPlan[],
  groupCount: number,
  options: QueryOptions = {},
): Promise<Array<Record<string, Record<string, boolean>>>> {
  const rows = await queryEntityBookmarksForRelationPlans(userId, plans, options)
  const output = Array.from(
    { length: groupCount },
    () => ({}) as Record<string, Record<string, boolean>>,
  )
  for (const row of rows) {
    const group = output[row.group_index]
    if (!group) continue
    group[row.object_id] ||= {}
    group[row.object_id]![row._bookmark_type] = true
  }
  return output
}

async function queryEntityBookmarksForRelationPlans(
  userId: string,
  plans: BookmarkRelationPlan[],
  options: QueryOptions = {},
): Promise<BookmarkRow[]> {
  const parameters: unknown[] = [userId]
  const subqueries: string[] = []
  for (const plan of plans) {
    const safeRelations = plan.relations.map(relation =>
      assertValidBookmarkRelation(relation, plan.entityTypeName),
    )
    if (plan.objectIds.length === 0) continue
    const objectIdsParameter = parameters.push(plan.objectIds)
    for (const relation of safeRelations) {
      subqueries.push(`
        SELECT object_id, '${relation.predicate}' AS _bookmark_type, ${plan.groupIndex} AS group_index
        FROM ${relation.table_name}
        WHERE subject_id = $1
          AND object_id = ANY($${objectIdsParameter}::uuid[])
          AND deleted_at IS NULL
      `)
    }
  }
  if (subqueries.length === 0) return []

  const { rows } = await read<BookmarkRow>(
    `/* queryEntityBookmarksForRelations */ \n      ${subqueries.join(' UNION ALL ')}`,
    parameters,
    options,
  )
  return rows
}

function assertValidBookmarkRelation(
  relation: BookmarkRelation,
  entityTypeName: EntityRelationEntityType,
): EntityRelationMetadata {
  const safeRelation = entityRelationMetadatum.find(
    relationData =>
      relationData.subject_type === 'user' &&
      relationData.is_bookmark &&
      relationData.object_type === entityTypeName &&
      relationData.table_name === relation.table_name &&
      relationData.predicate === relation.predicate,
  )
  if (!safeRelation) {
    throw new Error(`Unknown user bookmark relation: ${relation.table_name}:${relation.predicate}`)
  }
  return safeRelation
}
