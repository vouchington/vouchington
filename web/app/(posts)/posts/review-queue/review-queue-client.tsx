'use client'

import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import { markPostForReview, updateAdminReviewQueuePost } from '@/lib/api/client'
import { ExposureCooldownGate } from '@/components/moderation/exposure-cooldown-gate'
import { useExposureCooldown } from '@/components/moderation/use-exposure-cooldown'
import type { AdminReviewQueuePost, AdminReviewQueueResponse } from '@/types/admin-review-queue'
import { AdminPagination } from '@/components/admin/admin-pagination'
import { ReviewQueueHeader } from './review-queue-header'
import { ReviewQueueTable } from './review-queue-table'

export function AdminReviewQueueClient({
  initialData,
  isContinuation = false,
}: {
  initialData: AdminReviewQueueResponse
  isContinuation?: boolean
}) {
  const t = useTranslations()
  const { refresh } = useRouter()
  const [isPending, startTransition] = useTransition()
  const cooldown = useExposureCooldown()
  const [posts, setPosts] = useState(initialData.results)
  const { loadingIds: updatingPostIds, runWithLoadingId } = useLoadingIds()
  const [syncedResults, setSyncedResults] = useState(initialData.results)
  if (syncedResults !== initialData.results) {
    setSyncedResults(initialData.results)
    setPosts(initialData.results)
  }

  const { has_next_page, end_cursor } = initialData.page_info
  const reviewCount =
    isContinuation || (has_next_page && posts.length === 0)
      ? null
      : has_next_page
        ? initialData.results.length
        : posts.length
  const flaggedCount = posts.filter(
    post =>
      post.moderation_summary.evidence_summary.flagged_category_count > 0 ||
      post.moderation_summary.evidence_summary.signal_count > 0,
  ).length

  async function updatePost(
    post: AdminReviewQueuePost,
    status: 'approved' | 'rejected' | 'in_review',
  ) {
    try {
      if (status === 'in_review') {
        const response = await markPostForReview(post.id)
        setPosts(current =>
          current.map(item =>
            item.id === post.id
              ? {
                  ...item,
                  clearance_status:
                    response.clearance_status as AdminReviewQueuePost['clearance_status'],
                }
              : item,
          ),
        )
        toast.success('Post marked for re-review')
      } else {
        const response = await updateAdminReviewQueuePost(post.id, status)
        setPosts(current =>
          status === 'approved'
            ? current.filter(item => item.id !== post.id)
            : current.map(item => (item.id === post.id ? { ...item, ...response.post } : item)),
        )
        // Refresh the capped first page so the heading becomes exact when the queue shrinks.
        if (status === 'approved' && has_next_page && !isContinuation) startTransition(refresh)
        toast.success(status === 'approved' ? 'Post approved' : 'Post rejected')
      }
    } catch (err) {
      onError(err, { fallback: t('shared.requestError.postUpdate') })
    }
  }

  return (
    <ExposureCooldownGate cooldown={cooldown}>
      <div>
        <ReviewQueueHeader
          reviewCount={reviewCount}
          hasNextPage={has_next_page}
          flaggedCount={flaggedCount}
          isPending={isPending}
          onRefresh={() => {
            void cooldown.refreshExposureState()
            startTransition(() => {
              refresh()
            })
          }}
        />
        <ReviewQueueTable
          posts={posts}
          pageOnly={isContinuation || has_next_page}
          updatingPostIds={updatingPostIds}
          onUpdate={(post, status) => {
            void runWithLoadingId(post.id, () => updatePost(post, status))
          }}
          onReveal={postId => cooldown.recordReveal({ postId, surface: 'review_queue' })}
          revealDisabled={cooldown.revealBlocked}
        />
        <AdminPagination
          nextHref={
            has_next_page && end_cursor
              ? `/posts/review-queue?after=${encodeURIComponent(end_cursor)}`
              : null
          }
        />
      </div>
    </ExposureCooldownGate>
  )
}
