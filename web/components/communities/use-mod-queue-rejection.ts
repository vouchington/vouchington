'use client'

import type { Dispatch, TransitionStartFunction } from 'react'
import { ApiError } from '@vouchington/api-client'
import { rejectPost } from '@/lib/api/client'
import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ModQueueAction, ModQueueSelectionKey } from './mod-queue-state'
import type { ModQueueApprovalTarget } from './use-mod-queue-approval'

export function useModQueueRejection({
  clearSelected,
  communitySlug,
  dispatch,
  isStaff,
  posts,
  refresh,
  refreshPendingPosts,
  refreshPendingReports,
  rejectionReason,
  startTransition,
}: {
  clearSelected: (key: ModQueueSelectionKey) => void
  communitySlug: string
  dispatch: Dispatch<ModQueueAction>
  isStaff: boolean
  /** The waiting posts on screen, whose versions a rejection names. */
  posts: readonly ModQueueApprovalTarget[]
  refresh: () => void
  refreshPendingPosts: () => Promise<void>
  refreshPendingReports: () => Promise<void>
  rejectionReason: string
  startTransition: TransitionStartFunction
}) {
  const t = useTranslations()
  const changedMessageByCode = {
    COMMUNITY_POST_CONTENT_CHANGED: t('moderation.rejectPost.changedNotRejected'),
  }

  // 409 means the post changed or someone else decided it first: show the queue as it now is.
  async function reloadAfterConflict(failure: unknown) {
    if (failure instanceof ApiError && failure.status === 409) {
      await Promise.all([refreshPendingPosts(), refreshPendingReports()])
    }
  }

  async function reject(postId: string, text: string) {
    dispatch({ type: 'start', id: postId })
    try {
      await rejectPost(communitySlug, postId, {
        isStaff,
        text,
        reviewVersion: posts.find(post => post.id === postId)?.review_version,
      })
      dispatch({ type: 'content-removed', id: postId })
      dispatch({ type: 'reject-cancelled' })
      clearSelected(`post:${postId}`)
      startTransition(() => {
        refresh()
      })
    } catch (err) {
      const reviewConflict =
        err instanceof ApiError && err.status === 409 && (!err.code || err.code === 'CONFLICT')
      dispatch({
        type: 'fail',
        message: onError(err, {
          display: 'inline',
          useServerMessage: !reviewConflict,
          fallback: reviewConflict
            ? t('moderation.rejectPost.reviewConflict')
            : t('extracted.communities.modQueue.failedToRejectPost_05661041'),
          displayMessageByCode: changedMessageByCode,
        }),
      })
      await reloadAfterConflict(err)
    } finally {
      dispatch({ type: 'stop' })
    }
  }

  return {
    changedMessageByCode,
    handleRejectImmediate: (postId: string) => reject(postId, ''),
    handleRejectSubmit: (postId: string) => reject(postId, rejectionReason),
    reloadAfterConflict,
  }
}
