'use client'

import type { RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import { ListContinuation } from './list-continuation'

interface PaginatedListFooterProps {
  mode?: 'continuation' | 'retry-only'
  fetchError: Error | null
  canLoadMore: boolean
  loadingMore: boolean
  clearError: () => void
  loadMore: () => void | Promise<void>
  loadMoreLabel?: string
  /** Read out where the focus goes when the button disappears. The default is "End of list". */
  endLabel?: string
  /** Set by a list that loads the next page when the footer scrolls into view. */
  sentinelRef?: RefObject<HTMLDivElement | null>
}

export function PaginatedListFooter({
  mode = 'continuation',
  fetchError,
  canLoadMore,
  loadingMore,
  clearError,
  loadMore,
  loadMoreLabel,
  endLabel,
  sentinelRef,
}: PaginatedListFooterProps) {
  const t = useTranslations()
  const isShown = canLoadMore && (mode === 'continuation' || fetchError !== null)
  const buttonLabel = fetchError
    ? t('extracted.shared.paginatedListFooter.retry_942087cc')
    : loadingMore
      ? t('extracted.shared.paginatedListFooter.loading_ba3bbbe1')
      : (loadMoreLabel ?? t('extracted.shared.paginatedListFooter.loadMore_ac8991ef'))

  return (
    <ListContinuation
      isShown={isShown}
      sentinelRef={sentinelRef}
      endLabel={endLabel}
    >
      <div
        data-pw='paginated-list-continuation'
        className='flex flex-col items-center gap-2 py-4'
      >
        {fetchError && (
          <p
            data-pw='paginated-list-retry'
            className='text-sm text-destructive'
            role='alert'
            aria-live='assertive'
          >
            {t('extracted.shared.paginatedListFooter.failedToLoadMore_e1499d61')}
          </p>
        )}
        <Button
          data-pw='paginated-list-footer-load-more'
          variant='outline'
          size='touchSm'
          disabled={loadingMore}
          onClick={() => {
            if (fetchError) clearError()
            void loadMore()
          }}
        >
          {buttonLabel}
        </Button>
      </div>
    </ListContinuation>
  )
}
