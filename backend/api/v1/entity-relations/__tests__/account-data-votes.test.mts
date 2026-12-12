import { describe, expect, it } from 'vitest'
import {
  createTestAgent,
  createTestUser,
  insertTestAgentModeration,
  insertTestAgentPrompt,
  insertTestPost,
  insertTestRssFeedDirect,
  insertTestRssFeedItem,
  insertTestTopic,
  insertTestUrlHostname,
  insertPostElectionVote,
  insertRssFeedItemVote,
  insertTopicElectionVote,
  insertUserVouchElectionVote,
  upsertHostnameVote,
} from '@voucha/test-helpers'
import { v7 as uuidv7 } from 'uuid'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { upsertEntityRelation } from '@services/entity-relations/upsert'
import { upsertEntityRelationElectionVotes } from '@services/elections-votes/entity-relation'
import { upsertAgentModerationElectionVotes } from '@services/elections-votes/agent-moderation'
import { getUserTagTopics } from '@services/topics/user-tag-topics'
import { streamVotes } from '@services/account-data-requests/stream'

describe('account-data vote export', () => {
  it('exports Clear events for relation and moderation votes', async () => {
    const voter = await createTestUser()
    const target = await createTestUser()
    const [tag] = await getUserTagTopics()
    const relationMetadata = getEntityRelationMetadataOrThrow({
      subjectType: 'user',
      predicate: 'category',
      objectType: 'topic',
    })
    const [relation] = await upsertEntityRelation(voter, relationMetadata, target, [tag!])
    if (!relation?.id) throw new Error('Expected user-tag relation')
    const agent = await createTestAgent({ agentType: 'moderator', activated: true })
    const promptId = await insertTestAgentPrompt({ agentId: agent.id, activated: true })
    const postId = await insertTestPost({
      title: `Cleared moderation export ${crypto.randomUUID()}`,
      slug: `cleared-moderation-export-${crypto.randomUUID()}`,
      createdById: voter.id,
      markdown: 'Cleared vote export fixture.',
    })
    const moderationId = await insertTestAgentModeration({
      postId,
      promptId,
      agentId: agent.id,
      flagged: false,
      results: { flagged: false },
    })

    await upsertEntityRelationElectionVotes(
      voter.id,
      [{ entityId: relation.id, score: 0 }],
      undefined,
      relationMetadata,
    )
    await upsertAgentModerationElectionVotes(voter.id, [{ entityId: moderationId, score: 1 }])
    await upsertAgentModerationElectionVotes(voter.id, [{ entityId: moderationId, score: null }])

    const votes = await collectRows(streamVotes(voter.id))

    expect(votes).toContainEqual(
      expect.objectContaining({
        entity_type: 'entity_relation',
        entity_id: relation.id,
        choice: 'clear',
      }),
    )
    expect(votes).toContainEqual(
      expect.objectContaining({
        entity_type: 'agent_moderation',
        entity_id: moderationId,
        choice: 'clear',
      }),
    )
  })

  it('exports Clear and Neutral as distinct choices for every sentiment vote', async () => {
    const voter = await createTestUser()
    const target = await createTestUser()
    const random = crypto.randomUUID()
    const postId = await insertTestPost({
      title: `Sentiment export ${random}`,
      slug: `sentiment-export-${random}`,
      createdById: voter.id,
      markdown: 'Sentiment export history fixture.',
    })
    const topicId = await insertTestTopic({
      name: `Sentiment export ${random}`,
      slug: `sentiment-export-topic-${random}`,
      createdById: voter.id,
    })
    const hostnameId = await insertTestUrlHostname({ hostname: `sentiment-${random}.example.com` })
    const rssFeed = await insertTestRssFeedDirect({})
    const rssFeedItemId = await insertTestRssFeedItem({
      rssFeedId: rssFeed.id,
      urlId: rssFeed.rss_feed_url_id,
      guid: `sentiment-export-${random}`,
      itemData: { title: 'Sentiment export history fixture.' },
      contentSha256: Buffer.alloc(32),
    })
    const oldVoteId = uuidv7({ msecs: Date.UTC(2020, 0, 1), seq: 0 })

    await Promise.all([
      insertPostElectionVote(voter.id, postId, null, oldVoteId),
      insertTopicElectionVote(voter.id, topicId, null, oldVoteId),
      upsertHostnameVote(hostnameId, voter.id, null, oldVoteId),
      insertRssFeedItemVote(voter.id, rssFeedItemId, null, oldVoteId),
      insertUserVouchElectionVote(voter.id, target.id, null, oldVoteId),
    ])
    await Promise.all([
      insertPostElectionVote(voter.id, postId, 0),
      insertTopicElectionVote(voter.id, topicId, 0),
      upsertHostnameVote(hostnameId, voter.id, 0),
      insertRssFeedItemVote(voter.id, rssFeedItemId, 0),
      insertUserVouchElectionVote(voter.id, target.id, 0),
    ])

    const votes = await collectRows(streamVotes(voter.id))
    for (const [entityType, entityId] of [
      ['post', postId],
      ['topic', topicId],
      ['hostname', hostnameId],
      ['rss_feed_item', rssFeedItemId],
      ['user_vouch', target.id],
    ] as const) {
      expect(
        votes
          .filter(vote => vote.entity_type === entityType && vote.entity_id === entityId)
          .map(vote => vote.choice),
      ).toEqual(['clear', 'neutral'])
    }
  })

  it('exports sentiment strengths and recommendation choices', async () => {
    const voter = await createTestUser()
    const target = await createTestUser()
    const random = crypto.randomUUID()
    const postId = await insertTestPost({
      title: `Semantic provenance export ${random}`,
      slug: `semantic-provenance-export-${random}`,
      createdById: voter.id,
      markdown: 'Semantic provenance export fixture.',
    })
    const recommendationPostId = await insertTestPost({
      title: `Recommendation provenance export ${random}`,
      slug: `recommendation-provenance-export-${random}`,
      createdById: voter.id,
      markdown: 'Recommendation provenance export fixture.',
      postType: 'topic_recommendation',
    })
    const topicId = await insertTestTopic({
      name: `Semantic provenance export ${random}`,
      slug: `semantic-provenance-export-topic-${random}`,
      createdById: voter.id,
    })
    const hostnameId = await insertTestUrlHostname({ hostname: `semantic-${random}.example.com` })
    const rssFeed = await insertTestRssFeedDirect({})
    const rssFeedItemId = await insertTestRssFeedItem({
      rssFeedId: rssFeed.id,
      urlId: rssFeed.rss_feed_url_id,
      guid: `semantic-provenance-export-${random}`,
      itemData: { title: 'Semantic provenance export fixture.' },
      contentSha256: Buffer.alloc(32),
    })

    await Promise.all([
      insertPostElectionVote(voter.id, postId, 2),
      insertPostElectionVote(voter.id, recommendationPostId, 1),
      insertTopicElectionVote(voter.id, topicId, 1),
      upsertHostnameVote(hostnameId, voter.id, -2),
      insertRssFeedItemVote(voter.id, rssFeedItemId, -1),
      insertUserVouchElectionVote(voter.id, target.id, 2),
    ])
    const votes = await collectRows(streamVotes(voter.id))
    expect(votes).toContainEqual(
      expect.objectContaining({ entity_type: 'post', entity_id: postId, choice: 'vouch' }),
    )
    expect(votes).toContainEqual(
      expect.objectContaining({
        entity_type: 'post',
        entity_id: recommendationPostId,
        choice: 'support',
      }),
    )
    expect(votes).toContainEqual(
      expect.objectContaining({ entity_type: 'topic', entity_id: topicId, choice: 'like' }),
    )
    expect(votes).toContainEqual(
      expect.objectContaining({
        entity_type: 'hostname',
        entity_id: hostnameId,
        choice: 'disavow',
      }),
    )
    expect(votes).toContainEqual(
      expect.objectContaining({
        entity_type: 'rss_feed_item',
        entity_id: rssFeedItemId,
        choice: 'dislike',
      }),
    )
    expect(votes).toContainEqual(
      expect.objectContaining({ entity_type: 'user_vouch', entity_id: target.id, choice: 'vouch' }),
    )
  })
})

async function collectRows(rows: AsyncGenerator<Record<string, unknown>>) {
  const collected: Record<string, unknown>[] = []
  for await (const row of rows) collected.push(row)
  return collected
}
