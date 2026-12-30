import { USER_FOLLOW_BLOCKED } from '@modules/on-error/error-codes'
import { isRelationLimitError } from '@services/entity-relations/relation-limits'
import { repairEntityBloomKeys } from '@services/entity-cache/repair-entity-keys'
import { invalidate } from '@services/entity-cache/invalidate'
import { enqueueRecalculateUserVoteWeight } from '@queues/vote-aggregation/enqueues/vote-weight'
import { upsertEntityRelation } from '@services/entity-relations/upsert'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { recordCopyrightStaydownExactMatchesForSurfaceOwner } from '@services/copyright-notices/staydown-matches'
import { enqueueLanguageDetection } from '@queues/content-analysis/enqueues'

export const processUserCreated = async ({ id }: { id: string }) => {
  await repairEntityBloomKeys('users', id)
  await Promise.all([
    invalidate.users(id),
    recordCopyrightStaydownExactMatchesForSurfaceOwner({ surface: 'user', ownerId: id }),
  ])
  void enqueueRecalculateUserVoteWeight(id)
  void enqueueLanguageDetection('user', id)
}

export const processUserUpdated = async ({ id }: { id: string }) => {
  await repairEntityBloomKeys('users', id)
  await Promise.all([
    invalidate.users(id),
    recordCopyrightStaydownExactMatchesForSurfaceOwner({ surface: 'user', ownerId: id }),
  ])
  void enqueueLanguageDetection('user', id)
}

export const processUserLoggedIn = async ({ id }: { id: string }) => {
  await invalidate.users(id)
  void enqueueRecalculateUserVoteWeight(id)
}

export const processAutoFollowReferrer = async ({
  newUserId,
  referrerId,
}: {
  newUserId: string
  referrerId: string
}) => {
  const followRelation = getEntityRelationMetadataOrThrow({
    subjectType: 'user',
    predicate: 'follow',
    objectType: 'user',
  })
  const creator = { __entity_type: 'user' as const, account_type: null, id: newUserId, roles: [] }
  // A signup retry or reconciliation replay must not resurrect a follow the user already removed.
  await upsertEntityRelation(creator, followRelation, { id: newUserId }, [{ id: referrerId }], {
    skipIfDeleted: true,
  }).catch((err: unknown) => {
    if (err instanceof Error && 'code' in err && err.code === USER_FOLLOW_BLOCKED) return
    if (!isRelationLimitError(err)) throw err
  })
}
