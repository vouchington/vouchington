'use client'

import { ApiError } from '@vouchington/api-client'
import onError from '@/lib/on-error'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatUtcDate } from '@ts-shared/utils/format'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { useRemovalFocus, useRowFocus } from '@vouchington/react-focus'
import { approveApplication, rejectApplication, getPaginatedPage } from '@/lib/api/client'
import { mergePageResultsById, mergeRecords } from '@ts-shared/utils/collections'
import type { CommunityApplicationStatus } from '@/types/api-responses'
import type { CommunityApplicationsResponseBody } from '@/types/api-responses/community-applications'
import { useTranslations } from '@/lib/i18n/use-translations'
import { getUserLabel } from '@/lib/users/user-helpers'
import { ApplicationDetailDialog } from './application-detail'
import { ApplicationReviewCard } from './application-review-card'
import { ApplicationReviewEmpty } from './application-review-empty'
import { useModerationActions } from './use-moderation-actions'

interface ApplicationReviewProps {
  data: CommunityApplicationsResponseBody
  communitySlug: string
}

export function ApplicationReview({ data, communitySlug }: ApplicationReviewProps) {
  const uiLocale = useUiLocale()
  const t = useTranslations()
  const { refresh } = useRouter()
  const endpoint = `/api/v1/communities/${encodeURIComponent(communitySlug)}/applications`
  const {
    pages,
    hasNextPage,
    endCursor,
    loadMore,
    loadingMore,
    fetchError,
    clearError,
    resetKey,
    refreshLoadedPages,
  } = usePaginatedList(data, endpoint, {})
  const results = mergePageResultsById(pages)
  const communityApplications = mergeRecords(pages, page => page.community_application_summaries)
  const users = mergeRecords(pages, page => page.users)
  const { loading, begin, finish } = useModerationActions<'approved' | 'rejected'>()
  // A different draft or request can outlive the row the moderator just used.
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const actingId = focusedId && loading.has(focusedId) ? focusedId : null
  const [reasons, setReasons] = useState<ReadonlyMap<string, string>>(() => new Map())
  function closeRejection(id: string) {
    setReasons(current => {
      const next = new Map(current)
      next.delete(id)
      return next
    })
  }
  const [error, setError] = useState<string | null>(null)
  const [statusOverrides, setStatusOverrides] = useState<
    Readonly<Record<string, CommunityApplicationStatus>>
  >({})
  const actionFocus = useRowFocus({
    editingId: null,
    confirmingId: focusedId && reasons.has(focusedId) ? focusedId : null,
    acting: actingId ? { rowId: actingId, selector: '[data-focus-opener]:not(:disabled)' } : null,
  })
  // The list holds only pending applications, so a reviewed one goes away with the next refresh.
  const removalFocus = useRemovalFocus(focusedId && statusOverrides[focusedId] ? focusedId : null)
  const [openApplicationId, setOpenApplicationId] = useState<string | null>(null)

  const applications = results.flatMap(result => {
    const application = communityApplications[result.id]
    return application
      ? [{ ...application, status: statusOverrides[application.id] ?? application.status }]
      : []
  })

  const openApplication = applications.find(application => application.id === openApplicationId)

  async function showDecisionError(err: unknown, fallback: string) {
    if (err instanceof ApiError && err.status === 422) {
      // A validation error may leave the application pending. Keep its draft and
      // let the refreshed status decide whether the controls should remain.
      setError(
        onError(err, {
          display: 'inline',
          fallback: t('shared.membership.applicationChanged'),
          useServerMessage: false,
        }),
      )
      refresh()
      if (pages.length > 1)
        await refreshLoadedPages(() =>
          getPaginatedPage<CommunityApplicationsResponseBody>(endpoint, {}),
        )
      return
    }
    setError(onError(err, { display: 'inline', fallback }))
  }

  async function submitDecision(
    applicationId: string,
    decision: 'approved' | 'rejected',
    reason = '',
  ) {
    if (!begin(applicationId, decision)) return
    setError(null)
    try {
      if (decision === 'approved') await approveApplication(communitySlug, applicationId)
      else await rejectApplication(communitySlug, applicationId, reason)
      setStatusOverrides(current => ({ ...current, [applicationId]: decision }))
      if (decision === 'rejected') closeRejection(applicationId)
      refresh()
    } catch (err) {
      await showDecisionError(
        err,
        decision === 'approved'
          ? t('extracted.communities.applicationReview.failedToApproveApplication_ebdd8f6e')
          : t('extracted.communities.applicationReview.failedToRejectApplication_a6453cea'),
      )
    } finally {
      finish(applicationId)
    }
  }

  return (
    <div
      ref={removalFocus}
      className='space-y-4'
    >
      {error && (
        <div
          role='alert'
          className='rounded-md bg-destructive/10 p-3 text-sm text-destructive'
        >
          {error}
        </div>
      )}
      <InfiniteScroll
        hasNextPage={hasNextPage}
        endCursor={endCursor}
        onLoadMore={loadMore}
        loadingMore={loadingMore}
        fetchError={fetchError}
        clearError={clearError}
        resetKey={resetKey}
        itemCount={applications.length}
        emptyState={<ApplicationReviewEmpty />}
      >
        <div
          ref={actionFocus}
          className='space-y-4'
        >
          {applications.map(application => (
            <ApplicationReviewCard
              key={application.id}
              application={application}
              user={users[application.user_id]}
              onFocus={() => setFocusedId(application.id)}
              isLoading={loading.has(application.id)}
              isRejecting={reasons.has(application.id)}
              rejectionReason={reasons.get(application.id) ?? ''}
              onRejectionReasonChange={reason =>
                setReasons(current => new Map(current).set(application.id, reason))
              }
              onApprove={() => submitDecision(application.id, 'approved')}
              onConfirmReject={() =>
                submitDecision(application.id, 'rejected', reasons.get(application.id))
              }
              onCancelReject={() => closeRejection(application.id)}
              onStartReject={() => setReasons(current => new Map(current).set(application.id, ''))}
              onShowDetails={() => setOpenApplicationId(application.id)}
            />
          ))}
        </div>
      </InfiniteScroll>
      {openApplication && (
        <ApplicationDetailDialog
          communitySlug={communitySlug}
          applicationId={openApplication.id}
          applicantLabel={getUserLabel(users[openApplication.user_id], t)}
          appliedDate={t('extracted.communities.applicationReview.appliedDate_6e231f5e', {
            date: formatUtcDate(openApplication.created_at, uiLocale),
          })}
          onClose={() => setOpenApplicationId(null)}
        />
      )}
    </div>
  )
}
