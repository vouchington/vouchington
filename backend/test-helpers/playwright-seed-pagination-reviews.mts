import type { TransactionQuery } from '@data-stores/psql'
import { approveSeedPosts } from './playwright-seed-rows.mts'

async function seedPlaywrightPaginationReviews(query: TransactionQuery): Promise<void> {
  const suffixes = Array.from({ length: 20 }, (_, i) => (i + 0x50).toString(16))
  const postIds = suffixes.map(idx => `019c64e6-f720-7002-a002-0000000000${idx}`)
  await query(
    `/* seedPlaywrightPaginationReviews */
  INSERT INTO posts (
    id,
    post_type,
    markdown,
    gemini_embedding_2_content_sha256,
    llm_moderation_content_sha256,
    created_via
  )
  SELECT post_id, 'review',
    'Pagination test review ' || suffix || ': This is a seeded review to ensure the /reviews page has enough items for infinite scroll pagination testing.',
    decode(repeat('00', 30) || 'ff' || suffix, 'hex'),
    decode(repeat('00', 30) || 'ff' || suffix, 'hex'),
    'system'
  FROM unnest($1::uuid[], $2::text[]) AS reviews(post_id, suffix)
  ON CONFLICT (id) DO NOTHING
      `,
    [postIds, suffixes],
  )
  await approveSeedPosts(query, postIds)
  await query(
    `/* seedPlaywrightPaginationReviews */
  INSERT INTO post_review_topic_ratings (post_id, topic_id, rating, order_index)
  SELECT post_id, '019c64e6-f710-74cb-b36d-130af8ff1067', ((ordinal - 1) % 5) + 1, 0
  FROM unnest($1::uuid[]) WITH ORDINALITY AS reviews(post_id, ordinal)
  ON CONFLICT (post_id, topic_id) DO UPDATE SET
    rating = EXCLUDED.rating,
    order_index = EXCLUDED.order_index
      `,
    [postIds],
  )
  await query(
    `/* seedPlaywrightPaginationReviews */ UPDATE relation__post__category__topic SET votes_score_up = 1, votes_count_up = 1 WHERE object_id IN ( '019c64e6-f710-74cb-b36d-130af8ff1067', '019c64e6-f713-7bf3-8b1e-a869aa7c9cf1', '019c64e6-f716-722f-b05c-f4c4f7b93cd0' )`,
  )
  await query(
    `/* seedPlaywrightPaginationReviews */ INSERT INTO post_review_topic_ratings (post_id, topic_id, rating, order_index) VALUES ('019c64e6-f720-7002-a002-000000000010', '019c64e6-f713-7bf3-8b1e-a869aa7c9cf1', 5, 0), ('019c64e6-f720-7002-a002-000000000011', '019c64e6-f713-7bf3-8b1e-a869aa7c9cf1', 4, 0), ('019c64e6-f720-7002-a002-000000000012', '019c64e6-f713-7bf3-8b1e-a869aa7c9cf1', 5, 0) ON CONFLICT (post_id, topic_id) DO UPDATE SET rating = EXCLUDED.rating, order_index = EXCLUDED.order_index`,
  )
  await query(
    `/* seedPlaywrightPaginationReviews */ DELETE FROM posts WHERE id = '019c64e6-f720-7002-a002-000000000020'`,
  )
  await query(
    `/* seedPlaywrightPaginationReviews */ INSERT INTO posts ( id, post_type, markdown, gemini_embedding_2_content_sha256, llm_moderation_content_sha256, created_via ) VALUES ( '019c64e6-f720-7002-a002-000000000020', 'review', 'Comparing Chase Sapphire Preferred vs American Express Gold. Both are excellent travel cards but serve different purposes.', decode('000000000000000000000000000000000000000000000000000000000000000e', 'hex'), decode('000000000000000000000000000000000000000000000000000000000000000e', 'hex'), 'system' ) ON CONFLICT (id) DO NOTHING`,
  )
  await approveSeedPosts(query, ['019c64e6-f720-7002-a002-000000000020'])
  await query(
    `/* seedPlaywrightPaginationReviews */ INSERT INTO post_review_topic_ratings (post_id, topic_id, rating, order_index) VALUES ('019c64e6-f720-7002-a002-000000000020', '019c64e6-f710-74cb-b36d-130af8ff1067', 5, 0), ('019c64e6-f720-7002-a002-000000000020', '019c64e6-f713-7bf3-8b1e-a869aa7c9cf1', 3, 1) ON CONFLICT (post_id, topic_id) DO UPDATE SET rating = EXCLUDED.rating, order_index = EXCLUDED.order_index`,
  )
}

export { seedPlaywrightPaginationReviews }
