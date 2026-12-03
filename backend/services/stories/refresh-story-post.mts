import { beginTransaction, registerPostCommitAction } from '@data-stores/psql'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { getSystemUserByUsername } from '@services/users/system-users'
import { assertEntityRelationUpsertAllowed } from '@services/entity-relations/upsert'
import { writeEntityRelations } from '@services/entity-relations/write-relations'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { recordPostPublicationChange } from '@services/post-publication'
import { enqueueStoryPostAgent } from '@queues/ai-agents/enqueues/story-post'
import { enqueueReconcileStoryPostRelatedUrlProjectionsBestEffort } from '@queues/story-post-related-url-projections/enqueues'
import { getPostStoryByStoryId } from './get-post-stories.mts'
import {
  dispatchStoryPostRelationEffects,
  type StoryPostRelationEffects,
} from './story-post-relation-effects.mts'
import { markStoryPostRelatedUrlProjection } from './story-post-related-url-projection.mts'
import {
  pruneStoryPostCategoryTopics,
  readPriorStoryPostCategoryTopicIds,
  readStoryTopicIds,
} from './refresh-story-post-topics.mts'
import type { PrivateUser } from '@services/users/types'

type RefreshStoryPostQueryOptions = Omit<QueryOptions, 'query'> & {
  query?: TransactionQuery
  expectedPostId?: string
  captureCategoryChanges?: boolean
}

export type StoryPostRefreshResult = {
  postId: string
  impactedTopicIds: string[]
  dispatchPostCommitEffects: () => Promise<void>
}

type RefreshedStoryPost = StoryPostRefreshResult &
  Pick<StoryPostRelationEffects, 'categoryTopicRelations'>

/**
 * If a story post exists for this story, refresh it:
 * re-aggregate topic relations and restart the durable URL projection, then
 * re-enqueue the story-post summarisation agent with force=true so a stale
 * ai_summary_markdown is overwritten.
 *
 * Assignment, removal, and clustering callers include this refresh in their transaction.
 * If no story post exists yet (the story was never turned into a post), this is a no-op.
 */
export async function refreshStoryPostForStory(
  storyId: string,
  options: RefreshStoryPostQueryOptions = {},
): Promise<RefreshedStoryPost | null> {
  const existingQuery = options.query
  if (!existingQuery) {
    await using query = await beginTransaction()
    const result = await refreshStoryPostForStoryInTransaction(storyId, { query })
    await query.commit()
    if (result) {
      await result.dispatchPostCommitEffects()
      void enqueueStoryPostAgent(result.postId, { force: true })
    }
    return result
  }
  return refreshStoryPostForStoryInTransaction(storyId, { ...options, query: existingQuery })
}

async function refreshStoryPostForStoryInTransaction(
  storyId: string,
  {
    query,
    ...refreshOptions
  }: {
    query: TransactionQuery
    expectedPostId?: string
    captureCategoryChanges?: boolean
    client?: QueryOptions['client']
    readOnly?: boolean
  },
): Promise<RefreshedStoryPost | null> {
  const options = { ...refreshOptions, query }
  const postStory = await getPostStoryByStoryId(storyId, options)
  if (!postStory || (options.expectedPostId && options.expectedPostId !== postStory.post_id))
    return null

  const postId = postStory.post_id
  const topicIdsToLock = await readStoryTopicIds(query, storyId)
  const lockPageSize = 1_000
  await lockStoryRelationPages(lockPageSize, afterObjectId =>
    // lock-reason: prevents: writing a stale topic projection after a concurrent story source change; writer: story assignment, clustering and category relation writes.
    query<{ object_id: string }>(sql`/* refreshStoryPostForStory:lockTopics */
      SELECT object_id FROM relation__post__category__topic
      WHERE subject_id = ${postId}
        AND (deleted_at IS NULL OR object_id = ANY(${topicIdsToLock}::uuid[]))
        AND object_id >= COALESCE(${afterObjectId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND object_id IS DISTINCT FROM ${afterObjectId}::uuid
      ORDER BY subject_id, object_id LIMIT ${lockPageSize} FOR UPDATE`),
  )
  await lockStoryRelationPages(lockPageSize, afterObjectId =>
    // lock-reason: prevents: pruning a manually confirmed URL after a membership refresh captures or restarts projection; writer: manual related URL upsert, including confirmation of a projected URL.
    query<{ object_id: string }>(sql`/* lockStoryPostRelations:urls */
      SELECT object_id FROM relation__post__related__url
      WHERE subject_id = ${postId}
        AND object_id >= COALESCE(${afterObjectId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND object_id IS DISTINCT FROM ${afterObjectId}::uuid
      ORDER BY subject_id, object_id LIMIT ${lockPageSize} FOR UPDATE`),
  )

  // The durable URL projection resumes after the membership transaction commits.
  await markStoryPostRelatedUrlProjection(query, postId, storyId)

  // Topic sources may change while the relation locks wait. Use the new snapshot for writes.
  const [topicIds, storyTellerUser] = await Promise.all([
    readStoryTopicIds(query, storyId),
    getStoryTellerUser(),
  ])

  const priorTopicIds = await readPriorStoryPostCategoryTopicIds(postId, options)
  const categoryTopicRelation = getEntityRelationMetadataOrThrow({
    subjectType: 'post',
    objectType: 'topic',
    predicate: 'category',
  })

  // Category rows are deliberately locked and written in the existing relation-table order.
  if (topicIds.length > 0) {
    await assertEntityRelationUpsertAllowed(
      storyTellerUser,
      categoryTopicRelation,
      { id: postId },
      topicIds.map(id => ({ id })),
    )
  }
  await pruneStoryPostCategoryTopics(postId, topicIds, storyTellerUser.id, options)
  const categoryTopicRelations =
    topicIds.length > 0
      ? await writeEntityRelations(
          categoryTopicRelation,
          storyTellerUser,
          topicIds.map(id => ({ subject: { id: postId }, object: { id } })),
          { ...options, capturePublication: false },
        )
      : []

  const dispatchPostCommitEffects = async () => {
    await dispatchStoryPostRelationEffects(storyTellerUser, {
      relatedUrlRelation: getEntityRelationMetadataOrThrow({
        subjectType: 'post',
        objectType: 'url',
        predicate: 'related',
      }),
      relatedUrlRelations: [],
      categoryTopicRelation,
      categoryTopicRelations,
      handleVotes: false,
    })
  }
  const impactedTopicIds = [...new Set([...priorTopicIds, ...topicIds])]
  if (
    options.captureCategoryChanges &&
    (impactedTopicIds.length !== priorTopicIds.length ||
      impactedTopicIds.length !== topicIds.length)
  ) {
    await recordPostPublicationChange(query, {
      scope: { type: 'post', postId },
      reason: 'post_updated',
      impactedTopicIds,
    })
  }
  registerPostCommitAction(query, enqueueReconcileStoryPostRelatedUrlProjectionsBestEffort)
  return {
    postId,
    impactedTopicIds,
    categoryTopicRelations,
    dispatchPostCommitEffects,
  }
}

async function lockStoryRelationPages(
  pageSize: number,
  readPage: (afterObjectId: string | null) => Promise<{ rows: { object_id: string }[] }>,
  afterObjectId: string | null = null,
): Promise<void> {
  const { rows } = await readPage(afterObjectId)
  const last = rows.at(-1)
  if (last && rows.length === pageSize) {
    await lockStoryRelationPages(pageSize, readPage, last.object_id)
  }
}

async function getStoryTellerUser(): Promise<PrivateUser> {
  const systemUser = await getSystemUserByUsername('story-teller')
  if (!systemUser) throw new Error('refreshStoryPostForStory: @story-teller system user not found')
  return {
    __entity_type: 'user' as const,
    id: systemUser.id,
    username: systemUser.username,
    use_display_name_from: systemUser.use_display_name_from,
    roles: [] as readonly string[],
  } as unknown as PrivateUser
}
