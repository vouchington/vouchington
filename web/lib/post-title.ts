import type { Translator } from '@ts-shared/ui-messages'
import { untitledPost } from '@/components/posts/post-card/untitled-post'
import type { Post } from '@/types/posts'

export function getPostTitle(post: Post, t: Translator): string {
  return post.title?.trim() || t(untitledPost[post.post_type])
}

export function getCommentPageTitle(rootPost: Post, t: Translator): string {
  return t('extracted.comments.commentPermalink.commentOnTitle_02b6af38', {
    title: getPostTitle(rootPost, t),
  })
}
