import { beginTransaction, registerPostCommitAction } from '@data-stores/psql'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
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
  // The durable URL projection resumes after the membership transaction commits.
  await markStoryPostRelatedUrlProjection(query, postId, storyId)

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
