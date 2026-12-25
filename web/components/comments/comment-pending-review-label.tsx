'use client'

import type { Post } from '@/types/posts'
import { useTranslations } from '@/lib/i18n/use-translations'

/** Only its author and staff get the text of a comment that is not cleared yet. */
export function CommentPendingReviewLabel({ post }: { post: Post }) {
  const t = useTranslations()
  if (post.clearance_status !== 'pending' && post.clearance_status !== 'in_review') return null
  return (
    <p
      className='text-xs text-muted-foreground'
      data-pw='comment-pending-review'
    >
      {t('extracted.comments.commentNodeContent.pendingReview_f1c45f3f')}
    </p>
  )
}
