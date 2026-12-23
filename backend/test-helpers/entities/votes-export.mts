import { v7 as uuidv7 } from 'uuid'
import { createTestAgentModerationRetentionFixture } from './agent-moderation-retention.mts'
import { createTestPost, createTestTopic } from './create-test-entities.mts'
import { insertTestEntityRelationVote } from './entity-relation-votes.mts'
import { getEntityRelation, insertEntityRelation } from './entity-relations.mts'
import {
  insertTestAgentModeration,
  insertTestAgentModerationVote,
} from './post-llm-moderations.mts'
import { insertTestPostVote } from './post-votes.mts'
import { insertRssFeedItemVote } from './rss-feed-item-votes.mts'
import { createTestRssFeedItemWithUrl } from './test-entities.mts'
import { insertTopicElectionVote } from './topic-election-votes.mts'
import { upsertHostnameVote } from './url-hostnames/votes.mts'
import { insertTestUrlHostname } from './url-hostnames/mutations.mts'
import { insertUserVouchElectionVote } from './user-vouch-election-votes.mts'
import { createTestUser } from './users.mts'
import { createTestRssFeed } from '../rss-feed-create.mts'

export type ExpectedVote = {
  entity_type: string
  entity_id: string
  choice: string
  created_at: Date
}

/**
 * One voter with ballots in every entity vote table and an elected relation, interleaved by id,
 * plus four ballots that share one id. `expected` is votes.csv for that voter.
 */
export async function createTestVotesExportFixture(): Promise<{
  voterId: string
  expected: ExpectedVote[]
}> {
  const voter = await createTestUser()
  const target = await createTestUser()
  const post = await createTestPost({ user: voter })
  const otherPost = await createTestPost({ user: voter })
  const topic = await createTestTopic({ user: voter })
  const hostnameId = await insertTestUrlHostname({
    hostname: `votes-export-${post.id}.example.com`,
  })
  const feed = await createTestRssFeed({})
  const item = await createTestRssFeedItemWithUrl(feed.id)
  const moderationFixture = await createTestAgentModerationRetentionFixture()
  const moderationId = await insertTestAgentModeration(moderationFixture)

  await insertEntityRelation('relation__post__category__topic', post.id, topic.id)
  const [relation] = (await getEntityRelation(
    'relation__post__category__topic',
    post.id,
    topic.id,
  )) as Array<{ id: string }>

  const start = Date.now() - 60_000
  const ids = Array.from({ length: 9 }, (_, index) => uuidv7({ msecs: start + index }))
  const vote = (
    id: string,
    entity_type: string,
    entity_id: string,
    choice: string,
  ): ExpectedVote => ({
    entity_type,
    entity_id,
    choice,
    created_at: new Date(start + ids.indexOf(id)),
  })
  const relationVote = (id: string, score: -1 | 1) =>
    insertTestEntityRelationVote({
      relationTable: 'relation__post__category__topic',
      relationId: relation!.id,
      subjectId: post.id,
      userId: voter.id,
      score,
      id,
    })

  await insertTestPostVote(post.id, voter.id, '127.0.0.1', 1, ids[0])
  await relationVote(ids[1]!, 1)
  await insertTopicElectionVote(voter.id, topic.id, 2, ids[2])
  await upsertHostnameVote(hostnameId, voter.id, -1, ids[3])
  await insertRssFeedItemVote(voter.id, item.id, 0, ids[4])
  await relationVote(ids[5]!, -1)
  await insertTestAgentModerationVote({
    postId: moderationFixture.postId,
    moderationId,
    userId: voter.id,
    score: 1,
    id: ids[6]!,
  })
  await insertUserVouchElectionVote(voter.id, target.id, null, ids[7])
  // One id shared by two post ballots and two other tables: only (id, type, target) orders them.
  await insertTestPostVote(post.id, voter.id, '127.0.0.1', 2, ids[8])
  await insertTestPostVote(otherPost.id, voter.id, '127.0.0.1', -1, ids[8])
  await insertTopicElectionVote(voter.id, topic.id, -2, ids[8])
  await upsertHostnameVote(hostnameId, voter.id, 1, ids[8])

  const tiedPosts = [
    vote(ids[8]!, 'post', post.id, 'vouch'),
    vote(ids[8]!, 'post', otherPost.id, 'dislike'),
  ].toSorted((left, right) => left.entity_id.localeCompare(right.entity_id))
  const expected = [
    vote(ids[0]!, 'post', post.id, 'like'),
    vote(ids[1]!, 'entity_relation', relation!.id, 'confirm'),
    vote(ids[2]!, 'topic', topic.id, 'vouch'),
    vote(ids[3]!, 'hostname', hostnameId, 'dislike'),
    vote(ids[4]!, 'rss_feed_item', item.id, 'neutral'),
    vote(ids[5]!, 'entity_relation', relation!.id, 'dispute'),
    vote(ids[6]!, 'agent_moderation', moderationId, 'accurate'),
    vote(ids[7]!, 'user_vouch', target.id, 'clear'),
    vote(ids[8]!, 'hostname', hostnameId, 'like'),
    ...tiedPosts,
    vote(ids[8]!, 'topic', topic.id, 'disavow'),
  ]
  return { voterId: voter.id, expected }
}
