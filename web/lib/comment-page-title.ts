import type { Translator } from '@ts-shared/ui-messages'
import { getPostTitle } from '@/lib/post-title'
import type { Post } from '@/types/posts'

export function getCommentPageTitle(rootPost: Post, t: Translator): string {
  return t('extracted.comments.commentPermalink.commentOnTitle_02b6af38', {
    title: getPostTitle(rootPost, t),
  })
}
