import { replacePostRatings } from '@/lib/api/client/post-mutations'
import type { ReviewTopicEntry } from '../post-form-sections'

export type ReviewRatings = Parameters<typeof replacePostRatings>[1]

export async function syncReviewRatings(
  postId: string,
  original: ReviewRatings,
  reviewTopics: ReviewTopicEntry[],
): Promise<ReviewRatings> {
  const ratings = reviewTopics.map((topic, order_index) => ({
    topic_id: topic.topicId,
    rating: topic.rating,
    order_index,
  }))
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
    return original
  await replacePostRatings(postId, ratings, original)
  return ratings
}
