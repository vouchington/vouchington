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
  const { rejectionError, handleRejectImmediate, handleRejectSubmit, reloadAfterConflict } =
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
    const rejectsPendingPost =
      report.entity_type !== 'comment' && report.target_pending_community_review === true
    try {
      if (report.entity_type === 'comment') {
        // Deleting the comment closes its pending reports.
        await deletePost(report.entity_id)
      } else if (rejectsPendingPost) {
        await rejectPost(communitySlug, report.entity_id, {
          isStaff,
          text: '',
          reviewVersion: report.target_review_version ?? undefined,
        })
      } else {
        await unpublishCommunityPost(communitySlug, report.entity_id)
      }
      dispatch({ type: 'content-removed', id: report.entity_id })
      clearSelected(`report:${report.id}`)
      onSuccess(t('extracted.communities.modQueueReports.contentRemoved_c6d085f3'))
      startTransition(refresh)
    } catch (err) {
      dispatch({
        type: 'fail',
        message: rejectsPendingPost
          ? rejectionError(err)
          : onError(err, {
              display: 'inline',
              fallback: t('extracted.communities.modQueue.failedToUpdateReport_61bf19b3'),
            }),
      })
      await reloadAfterConflict(err)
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
