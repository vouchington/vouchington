import type { QueryOptions } from '@data-stores/psql/types'
import type { EntityRelationEntityType } from '@services/entity-relations/config'
import type { PrivateUser } from '@voucha/types/entities/user'
import { queryBookmarkGroupsForRelationPlans, type BookmarkRelationPlan } from './query.mts'
import {
  getUserBookmarkRelationsForEntityType,
  checkBookmarkBloomCandidatesByRelations,
  isBookmarkBloomFilterEnabled,
} from './bloom-filter.mts'
import { enqueueBackfillUserBookmarkBloomFilter } from '@queues/bloom-filters/enqueues'

export const getBookmarksForEntities = async (
  user: PrivateUser,
  entityTypeName: EntityRelationEntityType,
  entities: Array<{ id: string } | string>,
): Promise<Record<string, Record<string, boolean>>> => {
  const [bookmarks] = await getBookmarkMapsForEntityGroups(user, [{ entityTypeName, entities }])
  return bookmarks ?? {}
}

export async function getBookmarksForEntityGroups(
  user: PrivateUser,
  groups: Array<{
    entityTypeName: EntityRelationEntityType
    entities: Array<{ id: string } | string>
  }>,
) {
  const grouped = await getBookmarkMapsForEntityGroups(user, groups)
  const merged: Record<string, Record<string, boolean>> = {}
  for (const group of grouped) {
    for (const [entityId, bookmarks] of Object.entries(group)) {
      merged[entityId] ||= {}
      Object.assign(merged[entityId]!, bookmarks)
    }
  }
  return merged
}

export async function getBookmarkMapsForEntityGroups(
  user: PrivateUser,
  groups: Array<{
    entityTypeName: EntityRelationEntityType
    entities: Array<{ id: string } | string>
  }>,
  options: QueryOptions = {},
) {
  const plans: BookmarkRelationPlan[] = groups.flatMap((group, groupIndex) => {
    const objectIds = [
      ...new Set(group.entities.map(entity => (typeof entity === 'string' ? entity : entity.id))),
    ]
    const relations = getUserBookmarkRelationsForEntityType(group.entityTypeName)
    return objectIds.length > 0 && relations.length > 0
      ? [{ groupIndex, entityTypeName: group.entityTypeName, relations, objectIds }]
      : []
  })
  if (plans.length === 0) return groups.map(() => ({}))

  if (!isBookmarkBloomFilterEnabled()) {
    return queryBookmarkGroupsForRelationPlans(user.id, plans, groups.length, options)
  }

  const relationTableNames = [
    ...new Set(
      plans.flatMap(plan =>
        plan.relations.flatMap(relation =>
          relation.predicate === 'read' ? [] : [relation.table_name],
        ),
      ),
    ),
  ]
  const allObjectIds = [...new Set(plans.flatMap(plan => plan.objectIds))]
  // Bloom readiness describes committed bookmark data.
  const useBloom = !options.query && !options.client
  const bloomCandidatesByRelation = useBloom
    ? await checkBookmarkBloomCandidatesByRelations(user.id, relationTableNames, allObjectIds)
    : {}
  let needsBackfill = false
  const candidateIndexById = new Map(allObjectIds.map((id, index) => [id, index]))
  const narrowedPlans: BookmarkRelationPlan[] = []
  for (const plan of plans) {
    for (const relation of plan.relations) {
      const candidates = bloomCandidatesByRelation[relation.table_name]
      if (!candidates?.ready) {
        if (relation.predicate !== 'read') needsBackfill = true
        narrowedPlans.push({ ...plan, relations: [relation] })
        continue
      }
      const objectIds = plan.objectIds.filter(
        id => candidates.results[candidateIndexById.get(id)!] !== false,
      )
      if (objectIds.length > 0) narrowedPlans.push({ ...plan, relations: [relation], objectIds })
    }
  }
  if (useBloom && needsBackfill) void enqueueBackfillUserBookmarkBloomFilter({ userId: user.id })
  return queryBookmarkGroupsForRelationPlans(user.id, narrowedPlans, groups.length, options)
}

export const getBookmarksForEntity = async (
  user: PrivateUser,
  entityTypeName: EntityRelationEntityType,
  entity: { id: string } | string,
) => {
  const bookmarks = await getBookmarksForEntities(user, entityTypeName, [entity])
  const entityId = typeof entity === 'string' ? entity : entity.id
  return bookmarks[entityId] || {}
}
