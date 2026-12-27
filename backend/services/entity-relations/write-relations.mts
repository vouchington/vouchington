import { assertFollowsAllowed } from './user-block.mts'
import type { BasicUser } from '@voucha/types/entities/user'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import { getEntityRelationMetadataOrThrow, type EntityRelationMetadata } from './metadata.mts'
import { buildInsertQuery } from './build-insert-query.mts'
import { assertRelationLimits } from './relation-limits.mts'
import { assertPostRelatedUrlsAllowedForSubjects } from './assert-post-related-urls-allowed.mts'
import { assertUrlObjectsAreValid } from './assert-url-objects-are-valid.mts'
import { maintainBookmarkBloomAfterWrite } from './bookmark-bloom-maintenance.mts'
import { runRelationPublicationMutation } from './publication-mutation.mts'
import {
  handleElectionVotes,
  type EntityIdentifier,
  type EntityRelation,
  getEntityId,
  type InternalEntityRelationMutationResult,
  type UpsertEntityRelationsOptions,
  type UpsertEntityTypes,
} from './upsert-helpers.mts'

export async function writeEntityRelations(
  relation: EntityRelationMetadata,
  creator: BasicUser,
  pairs: Array<{
    subject: UpsertEntityTypes | EntityIdentifier
    object: UpsertEntityTypes | EntityIdentifier
  }>,
  options?: UpsertEntityRelationsOptions & QueryOptions,
): Promise<EntityRelation[]> {
  if (pairs.length === 0) return []

  await assertUrlObjectsAreValid(
    relation,
    pairs.map(pair => pair.object),
    creator.id,
    options,
  )
  const groups = groupPairsBySubject(pairs)
  await assertPostRelatedUrlsAllowedForSubjects(creator, relation, groups, options)
  const query = buildInsertQuery(relation, creator, pairs, options)
  const relations = await runRelationPublicationMutation(
    options,
    relation.table_name,
    'activate',
    pairs.map(pair => pair.object.id),
    relation.subject_type === 'user' ? pairs.map(pair => pair.subject.id) : [],
    async transactionQuery => {
      if (relation.table_name === 'relation__user__follow__user')
        await assertFollowsAllowed(
          transactionQuery,
          pairs.map(({ subject, object }) => ({ subject_id: subject.id, object_id: object.id })),
        )
      if (relation.table_name === 'relation__post__related__url')
        await assertRelationLimits(
          groups.map(({ subject, objects }) => ({
            relation,
            subjectId: subject.id,
            objectIds: objects.map(getEntityId),
            skipIfDeleted: options?.skipIfDeleted,
          })),
          { ...options, query: transactionQuery },
        )
      const { rows } = await transactionQuery<InternalEntityRelationMutationResult>(query)
      return rows
    },
  )

  await Promise.all([
    handleElectionVotes(creator, relation, relations, options),
    maintainBookmarkBloomAfterWrite(options?.query, relation, relations),
  ])

  return relations
}

/**
 * Inserts already safety-screened post related URLs in a caller-owned transaction. This narrow
 * boundary requires the caller to check capacity, safety, and authorization in this same
 * transaction. Projection receipts record safety decisions.
 * It dispatches no effects, leaving the caller's atomic publication unit intact.
 */
export async function insertPrevalidatedPostRelatedUrlEntityRelationsInTransaction(
  query: TransactionQuery,
  creator: BasicUser,
  postId: string,
  urlIds: readonly string[],
): Promise<EntityRelation[]> {
  if (urlIds.length === 0) return []

  const relation = getPostRelatedUrlRelationMetadata()
  const objects = urlIds.map(id => ({ id }))
  const insert = buildInsertQuery(
    relation,
    creator,
    objects.map(object => ({ subject: { id: postId }, object })),
  )
  const { rows } = await query<InternalEntityRelationMutationResult>(insert)
  return rows
}

function getPostRelatedUrlRelationMetadata(): EntityRelationMetadata {
  return getEntityRelationMetadataOrThrow({
    subjectType: 'post',
    predicate: 'related',
    objectType: 'url',
  })
}

function groupPairsBySubject(
  pairs: Array<{
    subject: UpsertEntityTypes | EntityIdentifier
    object: UpsertEntityTypes | EntityIdentifier
  }>,
): Array<{
  subject: UpsertEntityTypes | EntityIdentifier
  objects: Array<UpsertEntityTypes | EntityIdentifier>
}> {
  const groups = new Map<
    string,
    {
      subject: UpsertEntityTypes | EntityIdentifier
      objects: Array<UpsertEntityTypes | EntityIdentifier>
    }
  >()
  for (const pair of pairs) {
    const subjectId = getEntityId(pair.subject).toLowerCase()
    const existing = groups.get(subjectId)
    if (existing) existing.objects.push(pair.object)
    else groups.set(subjectId, { subject: pair.subject, objects: [pair.object] })
  }
  return [...groups.values()]
}
