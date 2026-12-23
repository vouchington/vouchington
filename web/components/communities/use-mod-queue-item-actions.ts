'use client'

import type { Dispatch, TransitionStartFunction } from 'react'
import { ApiError } from '@vouchington/api-client'
import { rejectPost, unpublishCommunityPost } from '@/lib/api/client'
import { STAFF_REJECTED_REASON_CODE } from '@/lib/api/client/communities'
import { deletePost } from '@/lib/api/client/post-mutations'
import { resolveCommunityModerationReport } from '@/lib/api/client/reports'
import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { CommunityModerationReport } from '@/types/api-responses'
import type { ModQueueAction, ModQueueSelectionKey } from './mod-queue-state'
import { useModQueueApproval } from './use-mod-queue-approval'

export function useModQueueItemActions({
  clearSelected,
  communitySlug,
  dispatch,
  isStaff,
  refresh,
  refreshPendingPosts,
  rejectionReason,
  startTransition,
}: {
  clearSelected: (key: ModQueueSelectionKey) => void
  communitySlug: string
  dispatch: Dispatch<ModQueueAction>
  isStaff: boolean
  refresh: () => void
  refreshPendingPosts: () => Promise<void>
  rejectionReason: string
  startTransition: TransitionStartFunction
}) {
  const t = useTranslations()
  const handleApprove = useModQueueApproval({
    clearSelected,
    communitySlug,
    dispatch,
    isStaff,
    refresh,
    refreshPendingPosts,
    startTransition,
  })
  const staffReasonCode = isStaff ? STAFF_REJECTED_REASON_CODE : undefined

  // 409 means someone else decided the post first: drop it from the queue.
  async function reloadAfterConflict(err: unknown) {
    if (err instanceof ApiError && err.status === 409) await refreshPendingPosts()
  }

  async function handleRejectSubmit(postId: string) {
    dispatch({ type: 'start', id: postId })
    try {
      await rejectPost(communitySlug, postId, rejectionReason, staffReasonCode)
      dispatch({ type: 'post-resolved', postId })
      dispatch({ type: 'reject-cancelled' })
      clearSelected(`post:${postId}`)
      startTransition(() => {
        refresh()
      })
    } catch (err) {
      dispatch({
        type: 'fail',
        message: onError(err, {
          display: 'inline',
          fallback: t('extracted.communities.modQueue.failedToRejectPost_05661041'),
        }),
      })
      await reloadAfterConflict(err)
    } finally {
      dispatch({ type: 'stop' })
    }
  }

  async function handleRejectImmediate(postId: string) {
    dispatch({ type: 'start', id: postId })
    try {
      await rejectPost(communitySlug, postId, '', staffReasonCode)
      dispatch({ type: 'post-resolved', postId })
      dispatch({ type: 'reject-cancelled' })
      clearSelected(`post:${postId}`)
      startTransition(() => {
        refresh()
      })
    } catch (err) {
      dispatch({
        type: 'fail',
        message: onError(err, {
          display: 'inline',
          fallback: t('extracted.communities.modQueue.failedToRejectPost_05661041'),
        }),
      })
      await reloadAfterConflict(err)
    } finally {
      dispatch({ type: 'stop' })
    }
  }

  async function handleResolveReport(
    report: CommunityModerationReport,
    status: 'reviewed' | 'dismissed',
  ) {
    dispatch({ type: 'start', id: report.id })
    try {
      await resolveCommunityModerationReport(communitySlug, report.id, status)
      dispatch({ type: 'report-resolved', reportId: report.id })
      clearSelected(`report:${report.id}`)
      onSuccess(
        status === 'dismissed'
          ? t('extracted.communities.modQueueReports.reportDismissed_a1f3c9d2')
          : t('extracted.communities.modQueueReports.reportReviewed_b27e41a8'),
      )
    } catch (err) {
      dispatch({
        type: 'fail',
        message: onError(err, {
          display: 'inline',
          fallback: t('extracted.communities.modQueue.failedToUpdateReport_61bf19b3'),
        }),
      })
    } finally {
      dispatch({ type: 'stop' })
    }
  }

  async function handleRemoveReportedContent(report: CommunityModerationReport) {
    dispatch({ type: 'start', id: report.id })
    // Set once the content is gone, so a failed resolve is not reported as a failed removal.
    let contentRemoved = false
    try {
      if (report.entity_type === 'comment') {
        // Deleting the comment closes its pending reports.
        await deletePost(report.entity_id)
      } else if (report.target_pending_community_review === true) {
        await rejectPost(communitySlug, report.entity_id, '', staffReasonCode)
        contentRemoved = true
        dispatch({ type: 'post-resolved', postId: report.entity_id })
        await resolveCommunityModerationReport(communitySlug, report.id, 'reviewed')
      } else {
        await unpublishCommunityPost(communitySlug, report.entity_id)
        contentRemoved = true
        await resolveCommunityModerationReport(communitySlug, report.id, 'reviewed')
      }
      dispatch({ type: 'report-resolved', reportId: report.id })
      clearSelected(`report:${report.id}`)
      onSuccess(t('extracted.communities.modQueueReports.contentRemoved_c6d085f3'))
      startTransition(refresh)
    } catch (err) {
      if (contentRemoved) {
        const fallback = t(
          'extracted.communities.modQueueReports.contentRemovedReportOpen_7d3e5a91',
        )
        const reason = onError(err, { fallback, display: 'inline' })
        dispatch({
          type: 'fail',
          message: reason === fallback ? fallback : `${fallback} ${reason}`,
        })
        startTransition(refresh)
      } else {
        dispatch({
          type: 'fail',
          message: onError(err, {
            display: 'inline',
            fallback: t('extracted.communities.modQueue.failedToUpdateReport_61bf19b3'),
          }),
        })
        await reloadAfterConflict(err)
      }
    } finally {
      dispatch({ type: 'stop' })
    }
  }

  function handleWarnReport(reportId: string) {
    // The backend already resolved the report as 'actioned'; just remove it from the list.
    dispatch({ type: 'report-resolved', reportId })
    clearSelected(`report:${reportId}`)
  }

  function handleBanEvasionAction(reportId: string) {
    dispatch({ type: 'report-resolved', reportId })
    clearSelected(`report:${reportId}`)
  }

  return {
    handleApprove,
    handleBanEvasionAction,
    handleRejectImmediate,
    handleRejectSubmit,
    handleRemoveReportedContent,
    handleResolveReport,
    handleWarnReport,
  }
}

export type ModQueueItemActions = ReturnType<typeof useModQueueItemActions>
