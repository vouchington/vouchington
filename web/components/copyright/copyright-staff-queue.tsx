'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { pageHasContinuation } from '@vouchington/api-client'
import { useRef, useState, useTransition, type ReactNode } from 'react'
import { Textarea } from '@/components/ui/textarea'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { usePendingAiRefresh } from '@/hooks/use-pending-ai-refresh'
import { listCopyrightReviewQueue } from '@/lib/api/client/copyright-notices'
import onError, { onSuccess } from '@/lib/on-error'
import type { CopyrightStaffQueueItem, CopyrightStaffQueuePage } from '@/types/copyright-notices'
import { useOptionalAuth } from '@/lib/auth/context'
import { Drafts, hasDecisionEdits, useDraftMap } from './use-copyright-staff-decision-draft'
import { CopyrightStaffCase } from './copyright-staff-case'

export function CopyrightStaffQueue({
  data,
  canAdminister = false,
}: {
  data: CopyrightStaffQueuePage
  canAdminister?: boolean
}) {
  const {
    pages,
    hasNextPage,
    endCursor,
    loadMore,
    loadingMore,
    fetchError,
    clearError,
    refreshLoadedPages,
    resetKey,
  } = usePaginatedList(
    data,
    '/api/v1/copyright-notices/review-queue',
    {},
    {
      loadPage: after => listCopyrightReviewQueue({ after }),
    },
  )
  const viewerId = useOptionalAuth()?.currentUser?.id
  const noticeById = new Map<string, CopyrightStaffQueueItem>()
  for (const page of pages) {
    for (const notice of page.copyright_notices) noticeById.set(notice.id, notice)
  }
  const notices = [...noticeById.values()]
  const pendingSubmissionKeys = notices.flatMap(notice => {
    const keys: string[] = []
    const form = notice.form_review
    if (form && !form.review && (!form.screening || form.screening.state === 'pending'))
      keys.push(`form:${form.intake_id}`)
    for (const appeal of notice.appeals)
      if (appeal.recommendation === null) keys.push(`appeal:${appeal.submission_id}`)
    for (const counter of notice.counter_notices)
      if (counter.guidance === null) keys.push(`counter:${counter.submission_id}`)
    for (const hold of notice.legal_holds)
      if (hold.guidance === null && hold.assessment === null)
        keys.push(`hold:${hold.submission_id}`)
    return keys
  })
  const lastErrorFromRefresh = useRef(false)
  async function refreshQueue() {
    lastErrorFromRefresh.current = true
    await refreshLoadedPages(() => listCopyrightReviewQueue())
  }
  const refreshTimedOut = usePendingAiRefresh(
    pendingSubmissionKeys.length > 0,
    refreshQueue,
    pendingSubmissionKeys.join('|'),
  )
  const [rationale, setRationale] = useState('')
  const [caseRevisions, setCaseRevisions] = useState<Record<string, number>>({})
  const [pending, startTransition] = useTransition()
  const trimmedRationale = rationale.trim()
  function runAction(
    noticeId: string,
    action: () => Promise<unknown>,
    success: string,
    { clearRationale = false }: { clearRationale?: boolean } = {},
  ) {
    if (pending || (clearRationale && !trimmedRationale)) return
    startTransition(async () => {
      try {
        await action()
        if (clearRationale) setRationale('')
        await refreshQueue()
        // Reset only the acted-on case if it remains in the queue.
        setCaseRevisions(current => ({ ...current, [noticeId]: (current[noticeId] ?? 0) + 1 }))
        onSuccess(success)
      } catch (err) {
        onError(err, {
          fallback: 'We could not record that copyright review action.',
          tags: { form: 'copyright-staff-review' },
        })
      }
    })
  }
  async function handleLoadMore() {
    if (fetchError && lastErrorFromRefresh.current) {
      await refreshQueue()
      return false
    }
    lastErrorFromRefresh.current = false
    return loadMore()
  }
  const canContinue = pageHasContinuation({ has_next_page: hasNextPage, end_cursor: endCursor })
  const showReviewControls = notices.length > 0 || canContinue
  return (
    <div className='space-y-5'>
      {showReviewControls && (
        <>
          {refreshTimedOut && (
            <output className='block text-sm text-muted-foreground'>
              The AI guidance is taking longer than expected. Refresh this page to check again.
            </output>
          )}
          <UnsavedChangesGuard dirty={rationale !== ''} />
          <Textarea
            aria-label='Review rationale'
            placeholder='State the basis for this decision.'
            value={rationale}
            readOnly={pending}
            onChange={event => setRationale(event.target.value)}
          />
          <p className='text-sm text-muted-foreground'>
            A rationale is required for every decision.
          </p>
        </>
      )}
      <CopyrightStaffDecisionDrafts
        key={viewerId}
        loaded={noticeById}
        canContinue={canContinue}
      >
        <InfiniteScroll
          hasNextPage={hasNextPage}
          endCursor={endCursor}
          onLoadMore={handleLoadMore}
          loadingMore={loadingMore}
          fetchError={fetchError}
          clearError={clearError}
          resetKey={resetKey}
          itemCount={notices.length}
          emptyState={<p className='text-muted-foreground'>No copyright cases need review.</p>}
        >
          {notices.map(notice => (
            <CopyrightStaffCase
              key={`${notice.id}:${caseRevisions[notice.id] ?? 0}`}
              canAdminister={canAdminister}
              notice={notice}
              pending={pending}
              rationale={trimmedRationale}
              submit={(action, success) =>
                runAction(notice.id, action, success, { clearRationale: true })
              }
              submitRecovery={(action, success) => runAction(notice.id, action, success)}
            />
          ))}
        </InfiniteScroll>
      </CopyrightStaffDecisionDrafts>
    </div>
  )
}

/** Only the queue owns these drafts. A refreshed page can temporarily displace an edited notice. */
function CopyrightStaffDecisionDrafts({
  children,
  loaded,
  canContinue,
}: {
  children: ReactNode
  loaded: ReadonlyMap<string, CopyrightStaffQueueItem>
  canContinue: boolean
}) {
  const state = useDraftMap()
  const hasOffPageDraft =
    canContinue && [...state[0]].some(([id, draft]) => !loaded.has(id) && hasDecisionEdits(draft))
  return (
    <Drafts.Provider value={state}>
      <UnsavedChangesGuard dirty={hasOffPageDraft} />
      {children}
    </Drafts.Provider>
  )
}
