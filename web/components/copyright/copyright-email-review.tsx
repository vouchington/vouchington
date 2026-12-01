'use client'

import { AdminPageHeader } from '@/components/admin/admin-page-header'
import type { CopyrightEmailIntakeQueuePage } from '@/types/copyright-notices'
import { CopyrightEmailReviewDetailPane } from './copyright-email-review-detail-pane'
import { CopyrightEmailReviewQueueList } from './copyright-email-review-queue'
import { useCopyrightEmailReviewQueue } from './copyright-email-review-queue-state'

export function CopyrightEmailReview({ data }: { data: CopyrightEmailIntakeQueuePage }) {
  const queue = useCopyrightEmailReviewQueue(data)
  return (
    <div className='space-y-4'>
      <AdminPageHeader
        title='Copyright email review'
        description='Staff must verify each parsed email and approve, reject, or ask the sender for more information before any case action.'
      />
      <CopyrightEmailReviewDetailPane
        items={queue.items}
        refreshTimedOut={queue.refreshTimedOut}
        resetToFirstPage={queue.resetToFirstPage}
      >
        {review => {
          const handleSelectQueueItem = review.selectQueueItem
          return (
            <CopyrightEmailReviewQueueList
              queue={queue}
              loading={review.loading}
              onSelect={handleSelectQueueItem}
              resetQueue={page => {
                queue.resetToFirstPage?.(page)
              }}
              setError={review.setError}
              setSuccess={review.setSuccess}
            />
          )
        }}
      </CopyrightEmailReviewDetailPane>
    </div>
  )
}
