import type { Dispatch, SetStateAction, TransitionStartFunction } from 'react'
import type { ModerationBulkAction } from '@/components/moderation/bulk-action-toolbar'
import {
  formatModerationBulkMessage,
  runModerationBulkOperations,
  type ModerationBulkOperation,
} from '@/components/moderation/bulk-operations'
import { ApiError } from '@vouchington/api-client'
import {
  MODERATOR_REASON_MAX_LENGTH,
  STAFF_PRIVATE_NOTE_MAX_LENGTH,
} from '@/lib/api/client/community-post-decisions'
import { resolveCommunityModerationReport } from '@/lib/api/client/reports'
import type { CommunityModerationReport } from '@/types/api-responses'
import { isBulkActionableReport } from './mod-queue-bulk-eligibility'
import { createModQueueBulkRequests } from './mod-queue-bulk-requests'
import type { ModQueueAction, ModQueueSelectionKey } from './mod-queue-state'

export async function confirmModQueueBulk({
  action,
  changedMessage,
  communitySlug,
  queue,
  selection,
}: {
  action: ModerationBulkAction
  /** Shown when a rejection is refused because its post changed. */
  changedMessage: string
  communitySlug: string
  queue: {
    dispatch: Dispatch<ModQueueAction>
    isStaff: boolean
    posts: readonly { id: string; review_version?: string }[]
    refresh: () => void
    refreshPendingPosts: () => Promise<void>
    refreshPendingReports: () => Promise<void>
    reportsById: ReadonlyMap<string, CommunityModerationReport>
    startTransition: TransitionStartFunction
  }
  selection: {
    bulkReason: string
    selectedKeys: ReadonlySet<ModQueueSelectionKey>
    setBulkAction: Dispatch<SetStateAction<ModerationBulkAction | null>>
    setBulkLoading: Dispatch<SetStateAction<boolean>>
    setBulkMessage: Dispatch<SetStateAction<string | null>>
    setSelectedKeys: Dispatch<SetStateAction<ReadonlySet<ModQueueSelectionKey>>>
  }
}) {
  const { dispatch, isStaff, refresh, reportsById, startTransition } = queue
  const postsById = new Map(queue.posts.map(post => [post.id, post]))
  const {
    bulkReason,
    selectedKeys,
    setBulkAction,
    setBulkLoading,
    setBulkMessage,
    setSelectedKeys,
  } = selection
  const selected = new Set(selectedKeys)
  const operations: ModerationBulkOperation<ModQueueSelectionKey>[] = []
  const skippedKeys = new Set<ModQueueSelectionKey>()
  const normalizedBulkReason = bulkReason
    .trim()
    .slice(0, isStaff ? STAFF_PRIVATE_NOTE_MAX_LENGTH : MODERATOR_REASON_MAX_LENGTH)
  let decidedElsewhere = false
  let hasChangedPost = false
  // A refusal shown for an earlier attempt says nothing about this one.
  dispatch({ type: 'error-cleared' })
  const { deleteCommentOnce, rejectPostOnce, unpublishPostOnce } = createModQueueBulkRequests({
    communitySlug,
    isStaff,
    text: normalizedBulkReason,
    onRejectionError: err => {
      if (!(err instanceof ApiError)) return
      if (err.status === 409) decidedElsewhere = true
      if (err.code === 'COMMUNITY_POST_CONTENT_CHANGED') hasChangedPost = true
    },
  })

  for (const key of selected) {
    if (key.startsWith('post:')) {
      if (action === 'dismiss') {
        skippedKeys.add(key)
        continue
      }
      const postId = key.slice(5)
      operations.push({
        id: key,
        run: async () => {
          await rejectPostOnce(postId, postsById.get(postId)?.review_version)
          dispatch({ type: 'post-resolved', postId })
        },
      })
    }
  }

  for (const key of selected) {
    if (!key.startsWith('report:')) continue
    const reportId = key.slice(7)
    const report = reportsById.get(reportId)
    if (!report) {
      skippedKeys.add(key)
      continue
    }

    if (!isBulkActionableReport(report)) {
      skippedKeys.add(key)
      continue
    }

    if (action === 'dismiss') {
      operations.push({
        id: key,
        run: async () => {
          await resolveCommunityModerationReport(communitySlug, report.id, 'dismissed')
          dispatch({ type: 'report-resolved', reportId: report.id })
        },
      })
      continue
    }

    if (report.entity_type === 'post' && report.target_pending_community_review === true) {
      operations.push({
        id: key,
        run: async () => {
          await rejectPostOnce(report.entity_id, report.target_review_version ?? undefined)
          dispatch({ type: 'post-resolved', postId: report.entity_id })
          await resolveCommunityModerationReport(communitySlug, report.id, 'reviewed')
          dispatch({ type: 'report-resolved', reportId: report.id })
        },
      })
    } else if (report.entity_type === 'post') {
      operations.push({
        id: key,
        run: async () => {
          await unpublishPostOnce(report.entity_id)
          await resolveCommunityModerationReport(communitySlug, report.id, 'reviewed')
          dispatch({ type: 'report-resolved', reportId: report.id })
        },
      })
    } else if (report.entity_type === 'comment') {
      operations.push({
        id: key,
        run: async () => {
          await deleteCommentOnce(report.entity_id)
          dispatch({ type: 'report-resolved', reportId: report.id })
        },
      })
    } else {
      skippedKeys.add(key)
    }
  }

  setBulkLoading(true)
  try {
    const failedKeys = await runModerationBulkOperations(operations)
    const remaining = new Set<ModQueueSelectionKey>([...failedKeys, ...skippedKeys])
    const succeeded = operations.length - failedKeys.size
    setSelectedKeys(remaining)
    setBulkAction(null)
    setBulkMessage(
      formatModerationBulkMessage({
        succeeded,
        failed: failedKeys.size,
        skipped: skippedKeys.size,
      }),
    )
    if (succeeded > 0)
      startTransition(() => {
        refresh()
      })
    if (hasChangedPost) dispatch({ type: 'fail', message: changedMessage })
    if (decidedElsewhere) {
      await Promise.all([queue.refreshPendingPosts(), queue.refreshPendingReports()])
    }
  } finally {
    setBulkLoading(false)
  }
}
