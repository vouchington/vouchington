import { useAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { getUserLabel } from '@/lib/users/user-helpers'
import type { Post } from '@/types/posts'

export function useCommentAuthor(post: Post, isPlaceholder: boolean) {
  const t = useTranslations()
  const { currentUser, isAuthenticated } = useAuth()
  const currentUserId = currentUser?.id
  const reportEntityId =
    isAuthenticated &&
    !isPlaceholder &&
    currentUserId &&
    post.created_by &&
    currentUserId !== post.created_by.id
      ? post.id
      : undefined

  const isAnonymous = post.is_anonymous && !post.created_by
  const username = isAnonymous
    ? t('extracted.comments.commentPermalink.anonymous_e7a8aa2d')
    : getUserLabel(post.created_by, t)

  return { username, isAnonymous, reportEntityId, isAuthenticated }
}
