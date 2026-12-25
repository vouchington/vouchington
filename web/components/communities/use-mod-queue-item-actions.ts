'use client'

import type { Dispatch, TransitionStartFunction } from 'react'
import { rejectPost, unpublishCommunityPost } from '@/lib/api/client'
import { deletePost } from '@/lib/api/client/post-mutations'
import { resolveCommunityModerationReport } from '@/lib/api/client/reports'
import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { CommunityModerationReport } from '@/types/api-responses'
import type { ModQueueAction, ModQueueSelectionKey } from './mod-queue-state'
import { useModQueueApproval, type ModQueueApprovalTarget } from './use-mod-queue-approval'
import { useModQueueRejection } from './use-mod-queue-rejection'

export function useModQueueItemActions({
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
  const handleApprove = useModQueueApproval({
    clearSelected,
    communitySlug,
    dispatch,
    isStaff,
    refresh,
    refreshPendingPosts,
    startTransition,
  })
  const { changedMessageByCode, handleRejectImmediate, handleRejectSubmit, reloadAfterConflict } =
    useModQueueRejection({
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
    })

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
        await rejectPost(communitySlug, report.entity_id, {
          isStaff,
          text: '',
          reviewVersion: report.target_review_version ?? undefined,
        })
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
            displayMessageByCode: changedMessageByCode,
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
