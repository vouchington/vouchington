import type { AdminReviewQueuePost } from '@/types/admin-review-queue'
import { getPostPagePath } from '@ts-shared/utils/post-paths'

function topicRecommendationReviewQueueHref(post: Pick<AdminReviewQueuePost, 'post_label'>) {
  return `/topic-recommendations?q=${encodeURIComponent(post.post_label)}`
}

export function getAdminReviewQueuePostHref(post: AdminReviewQueuePost): string | null {
  if (post.post_type === 'topic_recommendation') {
    return topicRecommendationReviewQueueHref(post)
  }
  if (post.post_type === 'comment') {
    if (post.root_post_type === 'topic_recommendation') {
      return topicRecommendationReviewQueueHref(post)
    }
    if (!post.root_slug || !post.root_post_type) return null
    return `${getPostPagePath(post.root_post_type, post.root_slug)}/comment/${post.id}`
  }

  return post.slug ? getPostPagePath(post.post_type, post.slug) : null
}
