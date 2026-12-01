'use client'

import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatUtcDateTime } from '@ts-shared/utils/format'
import { Button } from '@/components/ui/button'
import { TimeAgo } from '@/components/shared/time-ago'
import type {
  CopyrightEmailIntakeQueueItem,
  CopyrightEmailIntakeQueuePage,
} from '@/types/copyright-notices'
import { CopyrightEmailReplyRetry } from './copyright-email-reply-retry'
import { copyrightEmailReviewPathLabels } from './copyright-email-review-path'

/**
 * One row of the staff email review queue: the intake to open, why it still waits, and the retry for
 * a declined intake whose reply failed.
 */
export function CopyrightEmailQueueItem({
  item,
  disabled,
  onSelect,
  resetQueue,
  setError,
  setSuccess,
}: {
  item: CopyrightEmailIntakeQueueItem
  disabled: boolean
  onSelect: (id: string) => void
  resetQueue: (page: CopyrightEmailIntakeQueuePage) => void
  setError: (value: string | null) => void
  setSuccess: (value: string | null) => void
}) {
  const uiLocale = useUiLocale()
  return (
    <li>
      <Button
        data-pw='copyright-email-queue-item-select'
        data-intake-id={item.id}
        disabled={disabled}
        onClick={() => onSelect(item.id)}
        variant='link'
        className='h-auto max-w-full justify-start whitespace-normal p-0 text-left'
      >
        {copyrightEmailReviewPathLabels[item.review_path]} · received{' '}
        {formatUtcDateTime(item.received_at, uiLocale)}
      </Button>
      <p className='text-xs text-muted-foreground'>
        Received <TimeAgo date={item.received_at} />
      </p>
      {item.waiting_reason !== 'awaiting_review' && (
        <p className='text-xs text-destructive'>
          {item.waiting_reason === 'reply_bounced'
            ? 'Reply to the sender bounced'
            : 'Reply to the sender could not be sent'}
          , waiting <TimeAgo date={item.waiting_since} />
        </p>
      )}
      {item.waiting_reason === 'reply_failed' && (
        <CopyrightEmailReplyRetry
          intakeId={item.id}
          disabled={disabled}
          resetQueue={resetQueue}
          setError={setError}
          setSuccess={setSuccess}
        />
      )}
      {item.parse_status !== 'succeeded' && (
        <p className='text-xs text-destructive'>
          {item.parse_status === 'failed' ? 'Parse failed' : 'No parse recorded'}
        </p>
      )}
    </li>
  )
}
