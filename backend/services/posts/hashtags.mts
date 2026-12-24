import type { QueryOptions } from '@data-stores/psql/types'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { softDeleteEntityRelation } from '@services/entity-relations/delete'
import { upsertPostCategoryRelationRows } from './category-relation-insert.mts'
import { normalizeHashtag } from '@ts-shared/utils'
import { createUnlinkedTopicAliases } from '@services/topics/aliases'
import type { PrivateUser } from '@services/users/types'
import type { CreatePostUpdates } from './types.mts'
import {
  extractExplicitHashtag,
  getPostHashtagOccurrences,
  type HashtagOccurrence,
} from './hashtag-occurrences.mts'
import {
  getExistingExplicitHashtags,
  getExistingHashtagSources,
  replacePostHashtagSources,
  type PostHashtagSource,
} from './hashtag-sources.mts'
export { getRetainedPostCategories } from './hashtag-retained-categories.mts'

type Alias = { id: string; alias: string }

export async function syncPostHashtagCategoriesInTransaction(
  creator: PrivateUser,
  postId: string,
  updates: CreatePostUpdates,
  options: QueryOptions & { isNewPost?: boolean },
): Promise<{
  aliasRelations: Array<{ id: string }>
  topicRelations: Array<{ id: string; object_id: string }>
  hasHashtagSources: boolean
}> {
  const existingSources = options.isNewPost ? [] : await getExistingHashtagSources(postId, options)
  const existingExplicit =
    options.isNewPost || updates.categories !== undefined
      ? []
      : getExistingExplicitHashtags(existingSources)
  const occurrences = [
    ...(await getPostHashtagOccurrences(updates)),
    ...existingExplicit.flatMap(hashtag => extractExplicitHashtag(hashtag)),
  ]
  const aliases =
    occurrences.length > 0
      ? await createHashtagAliases(occurrences, options)
      : new Map<string, Alias>()
  const existingContributorsByAliasAndSource = new Map(
    existingSources.map(source => [
      `${source.topic_alias_id}:${source.source}`,
      source.contributor_user_id,
    ]),
  )
  const firstByAliasAndSource = new Map<string, PostHashtagSource>()
  for (const occurrence of occurrences) {
    const alias = aliases.get(occurrence.key)!
    const key = `${alias.id}:${occurrence.source}`
    if (!firstByAliasAndSource.has(key)) {
      firstByAliasAndSource.set(key, {
        aliasId: alias.id,
        contributorId:
          existingContributorsByAliasAndSource.get(`${alias.id}:${occurrence.source}`) ??
          creator.id,
        source: occurrence.source,
        authored: occurrence.authored,
      })
    }
  }
  await replacePostHashtagSources(postId, [...firstByAliasAndSource.values()], options)
  const aliasRelation = getEntityRelationMetadataOrThrow({
    subjectType: 'post',
    objectType: 'topic_alias',
    predicate: 'category',
  })
  if (!options.isNewPost) {
    const existingAliasIds = await getActiveRelationObjectIds(
      aliasRelation.table_name,
      postId,
      options,
    )
    const removedAliasIds: Array<{ id: string }> = []
    for (const id of existingAliasIds) {
      if (![...aliases.values()].some(alias => alias.id === id)) removedAliasIds.push({ id })
    }
    await softDeleteEntityRelation(creator, aliasRelation, { id: postId }, removedAliasIds, options)
  }
  const topicRelation = getEntityRelationMetadataOrThrow({
    subjectType: 'post',
    objectType: 'topic',
    predicate: 'category',
  })
  const topicIds =
    updates.categories === undefined
      ? []
      : [
          ...new Set(
            updates.categories.flatMap(category =>
              category.type === 'topic' ? [category.topic_id] : [],
            ),
          ),
        ]
  const upserted = await upsertPostCategoryRelationRows({
    aliasIds: [...aliases.values()].map(alias => alias.id),
    aliasRelation,
    creator,
    options,
    postId,
    topicIds,
    topicRelation,
  })
  return { ...upserted, hasHashtagSources: firstByAliasAndSource.size > 0 }
}

export async function getPostHashtagKeys(updates: CreatePostUpdates): Promise<string[]> {
  return [...new Set((await getPostHashtagOccurrences(updates)).map(occurrence => occurrence.key))]
}

function getOrderedHashtagAliasClaims(occurrences: HashtagOccurrence[]): HashtagOccurrence[] {
  const firstOccurrenceByKey = new Map<string, HashtagOccurrence>()
  for (const occurrence of occurrences) {
    if (!firstOccurrenceByKey.has(occurrence.key)) {
      firstOccurrenceByKey.set(occurrence.key, occurrence)
    }
  }
  return [...firstOccurrenceByKey.values()].toSorted((left, right) =>
    compareHashtagKeys(left.key, right.key),
  )
}

async function createHashtagAliases(
  occurrences: HashtagOccurrence[],
  options: QueryOptions,
): Promise<Map<string, Alias>> {
  const claims = getOrderedHashtagAliasClaims(occurrences)
  const created = await createUnlinkedTopicAliases(
    claims.map(claim => claim.authored),
    options,
  )
  return new Map(
    claims.map(claim => [claim.key, created.get(normalizeHashtag(claim.authored)!.key)!]),
  )
}

function compareHashtagKeys(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

async function getActiveRelationObjectIds(
  tableName: string,
  postId: string,
  options: QueryOptions,
): Promise<string[]> {
  const query = sql`/* getActiveRelationObjectIds */ SELECT object_id FROM `
  query.append(tableName)
  query.append(sql` WHERE subject_id = ${postId} AND deleted_at IS NULL`)
  const { rows } = await write<{ object_id: string }>(query, options)
  return rows.map(row => row.object_id)
}
