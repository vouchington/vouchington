import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  getEntityRelation,
  insertEntityRelation,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestTopic,
  insertTopicAliasForTest,
  readTestEntityRelationUserVotePage,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { createPost } from '../create.mts'

describe('community experience category handling on create', () => {
  it('rejects a new community experience with a muted explicit topic or muted hashtag', async () => {
    const owner = await createTestUser()
    const suffix = Math.random().toString(36).slice(2, 12)
    const [community, experienceTopic, mutedTopic, mutedHashtagTopic] = await Promise.all([
      insertTestCommunity({
        createdById: owner.id,
        should_allow_experience_posts: true,
      }),
      insertTestTopic({
        name: `Experience topic ${suffix}`,
        slug: `experience-topic-${suffix}`,
        createdById: owner.id,
      }),
      insertTestTopic({
        name: `Muted explicit topic ${suffix}`,
        slug: `muted-explicit-topic-${suffix}`,
        createdById: owner.id,
      }),
      insertTestTopic({
        name: `Muted hashtag topic ${suffix}`,
        slug: `muted-hashtag-topic-${suffix}`,
        createdById: owner.id,
      }),
    ])
    const hashtag = `mutedtag-${suffix}`
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
      insertEntityRelation('relation__community__mute__topic', community.id, mutedTopic),
      insertEntityRelation('relation__community__mute__topic', community.id, mutedHashtagTopic),
      insertTopicAliasForTest(mutedHashtagTopic, hashtag),
    ])

    await expect(
      createPost(owner, WEB_PROVENANCE, {
        post_type: 'experience',
        title: `Muted explicit ${suffix}`,
        markdown: 'Experience with a muted explicit topic.',
        community_id: community.id,
        experience_template_key: null,
        categories: [{ type: 'topic', topic_id: mutedTopic }],
        structured_data: {
          topic_ids: [experienceTopic],
          outcome_text: 'Updated',
          application_date: '2026-11-02',
        },
      }),
    ).rejects.toMatchObject({ status: 422 })

    await expect(
      createPost(owner, WEB_PROVENANCE, {
        post_type: 'experience',
        title: `Muted hashtag ${suffix}`,
        markdown: `Experience mentioning #${hashtag}.`,
        community_id: community.id,
        experience_template_key: null,
        structured_data: {
          topic_ids: [experienceTopic],
          outcome_text: 'Updated',
          application_date: '2026-11-02',
        },
      }),
    ).rejects.toMatchObject({ status: 422 })
  })

  it('creates both explicit and experience topic category relations and casts author votes once', async () => {
    const owner = await createTestUser()
    const suffix = Math.random().toString(36).slice(2, 12)
    const [community, explicitTopic, experienceTopic, sharedTopic] = await Promise.all([
      insertTestCommunity({
        createdById: owner.id,
        should_allow_experience_posts: true,
      }),
      insertTestTopic({
        name: `Explicit topic ${suffix}`,
        slug: `explicit-topic-${suffix}`,
        createdById: owner.id,
      }),
      insertTestTopic({
        name: `Experience only topic ${suffix}`,
        slug: `experience-only-topic-${suffix}`,
        createdById: owner.id,
      }),
      insertTestTopic({
        name: `Shared topic ${suffix}`,
        slug: `shared-topic-${suffix}`,
        createdById: owner.id,
      }),
    ])
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })

    const post = await createPost(owner, WEB_PROVENANCE, {
      post_type: 'experience',
      title: `Both topic categories ${suffix}`,
      markdown: 'Experience with both explicit and structured topics.',
      community_id: community.id,
      experience_template_key: null,
      categories: [
        { type: 'topic', topic_id: explicitTopic },
        { type: 'topic', topic_id: sharedTopic },
      ],
      structured_data: {
        topic_ids: [experienceTopic, sharedTopic],
        outcome_text: 'Approved',
        application_date: '2026-11-02',
      },
    })

    const topicRelation = getEntityRelationMetadataOrThrow({
      subjectType: 'post',
      objectType: 'topic',
      predicate: 'category',
    })
    for (const topicId of [explicitTopic, experienceTopic, sharedTopic]) {
      const relations = await getEntityRelation(topicRelation.table_name, post!.id, topicId)
      expect(relations).toHaveLength(1)
      const relationId = (relations[0] as { id: string }).id
      const votes = await readTestEntityRelationUserVotePage(owner.id, topicRelation.table_name, {
        limit: 10,
      })
      expect(votes.filter(vote => vote.entity_relation_id === relationId)).toMatchObject([
        { score: 1 },
      ])
    }
  })
})
