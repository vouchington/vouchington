import type { TransactionQuery } from '@data-stores/psql'
import { insertPostExperienceTopics } from '@services/posts/experience-topics'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { v7 as uuidv7 } from 'uuid'
import { postSeedTimestampMs } from '../seed-data/common.mts'
import { seedUser } from '../run-support.mts'

export async function seedPointTopics(
  query: TransactionQuery,
  postId: string,
  topicIds: string[],
): Promise<void> {
  await insertPostExperienceTopics(postId, topicIds, { query })
}

export async function seedPostTopicFixture(
  query: TransactionQuery,
  type: 'review' | 'experience',
): Promise<string> {
  // Route the foreground post to the same id partition as the seeded neighbor rows.
  const id = uuidv7({ msecs: postSeedTimestampMs(0) })
  return insertTestPost(
    {
      id,
      title: 'Post topic write capacity',
      slug: `explain-post-topics-${id}`,
      markdown: '',
      postType: type,
      clearanceStatus: 'pending',
      createdById: seedUser.id,
    },
    { query },
  )
}

export async function seedCardTopicFixture(
  transaction: TransactionQuery,
  count: number,
): Promise<string[]> {
  const topicIds = Array.from({ length: count }, () => uuidv7())
  // Seed the base and subtype rows together so this is a real credit-card topic set.
  await transaction(
    `/* seedPostTopicWriteCards */
    WITH cards AS (
      INSERT INTO topics(
        id, name, slug, created_via, created_by_id, topic_type, gemini_embedding_2_content_sha256)
      SELECT id, 'Post topic write capacity ' || id, 'explain-post-topic-' || id, 'system', $2, 'card',
        digest('Post topic write capacity ' || id, 'sha256')
      FROM unnest($1::uuid[]) AS card(id)
      RETURNING id
    )
    INSERT INTO card_topics (topic_id) SELECT id FROM cards`,
    [topicIds, seedUser.id],
  )
  return topicIds
}

export function experienceInput(topicIds: string[]) {
  return {
    experience_template_key: 'credit_card',
    structured_data: {
      currency: 'usd',
      topic_ids: topicIds,
      attempt: 'apply',
      application_date: '2026-03-15',
      result: 'approved',
      credit_score_range: '740-799',
    },
  }
}

export function orderedTopics(topicIds: string[]) {
  return topicIds.map((topic_id, order_index) => ({ topic_id, order_index }))
}

export async function readRatings(query: TransactionQuery, postId: string) {
  const { rows } = await query<{ topic_id: string; rating: number; order_index: number }>(
    `/* inspectPostTopicWriteRatings */ SELECT topic_id, rating, order_index
     FROM post_review_topic_ratings WHERE post_id = $1 ORDER BY order_index, topic_id`,
    [postId],
  )
  return rows
}

export async function readPointTopics(query: TransactionQuery, postId: string) {
  const { rows } = await query<{ topic_id: string; order_index: number }>(
    `/* inspectPostTopicWritePointTopics */ SELECT topic_id, order_index
     FROM post_experience_topics WHERE post_id = $1 ORDER BY order_index, topic_id`,
    [postId],
  )
  return rows
}
