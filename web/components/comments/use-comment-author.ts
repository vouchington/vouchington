import { useAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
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

  const username =
    post.created_by?.display_account?.name ||
    post.created_by?.username ||
    (post.is_anonymous
      ? t('extracted.comments.commentPermalink.anonymous_e7a8aa2d')
      : t('shared.user.deletedUser'))
  const isAnonymous = post.is_anonymous && !post.created_by

  return { username, isAnonymous, reportEntityId, isAuthenticated }
}
