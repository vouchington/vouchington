import type { PostType } from '@/types/posts'

export const untitledPost = {
  discussion: 'shared.untitledPost.discussion',
  experience: 'shared.untitledPost.experience',
  review: 'shared.untitledPost.review',
  comment: 'shared.untitledPost.comment',
  story: 'shared.untitledPost.story',
  article: 'shared.untitledPost.article',
  blog_post: 'shared.untitledPost.blog_post',
  link: 'shared.untitledPost.link',
  topic_recommendation: 'shared.untitledPost.topic_recommendation',
} as const satisfies Record<PostType, string>
