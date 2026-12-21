import type { PostType } from '@/types/posts'

export const postTypeKeys: Record<PostType, string> = {
  article: 'shared.postType.article',
  blog_post: 'shared.postType.blogPost',
  comment: 'shared.postType.comment',
  discussion: 'shared.postType.discussion',
  experience: 'shared.postType.experience',
  link: 'shared.postType.link',
  review: 'shared.postType.review',
  story: 'shared.postType.story',
  topic_recommendation: 'shared.postType.topicRecommendation',
}
