'use client'

import type { Dispatch, TransitionStartFunction } from 'react'
import { ApiError } from '@vouchington/api-client'
import { approvePost } from '@/lib/api/client'
import { STAFF_APPROVED_REASON_CODE } from '@/lib/api/client/community-post-decisions'
import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ModQueueAction, ModQueueSelectionKey } from './mod-queue-state'

/** A pending post as it was shown: its id and the version of its text. */
export type ModQueueApprovalTarget = { id: string; review_version?: string }

export function useModQueueApproval({
  clearSelected,
  communitySlug,
  dispatch,
  isStaff,
  refresh,
  refreshPendingPosts,
  startTransition,
}: {
  clearSelected: (key: ModQueueSelectionKey) => void
  communitySlug: string
  dispatch: Dispatch<ModQueueAction>
  isStaff: boolean
  refresh: () => void
  refreshPendingPosts: () => Promise<void>
  startTransition: TransitionStartFunction
}) {
  const t = useTranslations()

  async function handleApprove({ id: postId, review_version }: ModQueueApprovalTarget) {
    dispatch({ type: 'start', id: postId })
    try {
      await approvePost(
        communitySlug,
        postId,
        review_version,
        isStaff ? STAFF_APPROVED_REASON_CODE : undefined,
      )
      dispatch({ type: 'post-resolved', postId })
      clearSelected(`post:${postId}`)
      startTransition(() => {
        refresh()
      })
    } catch (err) {
      dispatch({
        type: 'fail',
        message: onError(err, {
          display: 'inline',
          fallback: t('extracted.communities.modQueue.failedToApprovePost_fe0bb0b7'),
          displayMessageByCode: {
            COMMUNITY_POST_CONTENT_CHANGED: t(
              'extracted.communities.modQueue.postChangedReviewAgain_5b2e9d14',
            ),
          },
        }),
      })
      // The queue moved on: show the current text, or drop a post someone else decided.
      if (err instanceof ApiError && err.status === 409) await refreshPendingPosts()
    } finally {
      dispatch({ type: 'stop' })
    }
  }

  return handleApprove
}
