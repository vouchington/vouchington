import type { Post } from '@/types/posts'

export function reviewedTopicsOf(post: Pick<Post, 'post_type' | 'review_topic_ratings'>) {
  if (post.post_type !== 'review') return []
  return (post.review_topic_ratings ?? []).flatMap(rating => (rating.topic ? [rating.topic] : []))
}

/**
 * The topic that a post page names. An experience has a primary topic that its author picked
 * first; `post_related_topics` is ranked by votes. Voters can remove that topic from the ranking,
 * and then the highest ranked topic is used, as for other posts.
 */
export function primaryTopicOf(post: Pick<Post, 'post_related_topics' | 'structured_data'>) {
  const topics = post.post_related_topics ?? []
  const topicIds = (post.structured_data as { topic_ids?: unknown } | null | undefined)?.topic_ids
  const primaryId: unknown = Array.isArray(topicIds) ? topicIds[0] : undefined
  return topics.find(topic => topic.id === primaryId) ?? topics[0]
}
