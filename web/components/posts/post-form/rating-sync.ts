import { replacePostRatings } from '@/lib/api/client/post-mutations'
import type { Post } from '@/types/posts'
import type { ReviewTopicEntry } from '../post-form-sections'

export async function syncReviewRatings(
  saved: Post,
  post: Post,
  reviewTopics: ReviewTopicEntry[],
): Promise<void> {
  const ratings = reviewTopics.map((topic, order_index) => ({
    topic_id: topic.topicId,
    rating: topic.rating,
    order_index,
  }))
  const original = post.review_topic_ratings ?? []
  if (
    ratings.length === original.length &&
    ratings.every(rating =>
      original.some(
        previous =>
          previous.topic_id === rating.topic_id &&
          previous.rating === rating.rating &&
          previous.order_index === rating.order_index,
      ),
    )
  )
    return
  await replacePostRatings(
    saved.id,
    ratings,
    original.map(({ topic_id, rating, order_index }) => ({ topic_id, rating, order_index })),
  )
}
