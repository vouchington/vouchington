'use client'

import { useState } from 'react'
import { formatUtcDate } from '@ts-shared/utils/format'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useRemovalFocus } from '@vouchington/react-focus'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { TimeAgo } from '@/components/shared/time-ago'
import { AppealDialog } from '@/components/appeals/appeal-dialog'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { communityHref } from '@/lib/links/entity-href'
import { listMyBans } from '@/lib/api/client/bans'
import type { MyActiveCommunityBan, MyBansResponse } from '@/types/my'
import Link from 'next/link'
import { useTranslations } from '@/lib/i18n/use-translations'

interface MyBansClientProps {
  initialData: MyBansResponse
}

export function MyBansClient({ initialData }: MyBansClientProps) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError, resetKey } =
    usePaginatedList(initialData, '/api/v1/my/bans', {}, { loadPage: listMyBans })
  const [unavailable, setUnavailable] = useState<Record<string, string | null>>({})
  const [dismissedId, setDismissedId] = useState<string | null>(null)
  const noticeFocus = useRemovalFocus(dismissedId)
  const bans = uniqueBans(pages.flatMap(page => page.bans)).filter(
    ban => !Object.hasOwn(unavailable, ban.id),
  )

  return (
    <div
      ref={noticeFocus}
      className='space-y-6'
    >
      <UnsavedChangesGuard dirty={Object.values(unavailable).some(Boolean)} />
      {Object.entries(unavailable).map(
        ([id, statement]) =>
          statement && (
            <div
              key={id}
              data-focus-row={id}
              className='space-y-2 rounded-md border p-4'
            >
              <p
                ref={focusIfLost}
                data-focus-return
                tabIndex={-1}
                role='alert'
              >
                {t('shared.requestError.banAppealUnavailable')}
              </p>
              <Textarea
                readOnly
                value={statement}
                aria-label={t('extracted.appeals.appealForm.statement_6171b2a4')}
              />
              <Button
                variant='outline'
                onClick={() => {
                  setDismissedId(id)
                  setUnavailable(prev => ({ ...prev, [id]: null }))
                }}
              >
                {t('extracted.ui.dialog.close_7d9eb7ac')}
              </Button>
            </div>
          ),
      )}
      <InfiniteScroll
        hasNextPage={hasNextPage}
        endCursor={endCursor}
        onLoadMore={loadMore}
        loadingMore={loadingMore}
        fetchError={fetchError}
        clearError={clearError}
        resetKey={resetKey}
        itemCount={bans.length}
        emptyState={
          <p
            className='text-sm text-muted-foreground'
            data-pw='my-bans-empty'
            tabIndex={-1}
            data-focus-fallback
          >
            {t('extracted.bans.myBansClient.youHaveNoActiveCommunityBans_058f05ed')}
          </p>
        }
      >
        <ul
          className='space-y-4'
          data-pw='my-bans-list'
          tabIndex={-1}
          data-focus-fallback
        >
          {bans.map(ban => (
            <li
              key={ban.id}
              className='rounded-md border bg-card p-4'
              data-pw='my-ban-item'
            >
              <div className='flex flex-wrap items-start justify-between gap-2'>
                <div className='flex flex-col gap-1'>
                  {ban.community_slug ? (
                    <p className='text-xs text-muted-foreground'>
                      {t('extracted.bans.myBansClient.community_a497fe96')}{' '}
                      <Link
                        href={communityHref({ slug: ban.community_slug })}
                        className='wrap-anywhere underline'
                        prefetch={false}
                      >
                        {ban.community_name}
                      </Link>
                    </p>
                  ) : (
                    <p className='text-xs text-muted-foreground'>
                      {t('extracted.bans.myBansClient.communityBan_8ec5b51b')}
                    </p>
                  )}
                  {ban.expires_at ? (
                    <p
                      className='text-xs text-muted-foreground'
                      data-pw='my-ban-expires'
                    >
                      {t('extracted.bans.myBansClient.expires_8353d67b')}{' '}
                      <time
                        dateTime={ban.expires_at}
                        title={ban.expires_at}
                      >
                        {formatUtcDate(ban.expires_at, uiLocale)}
                      </time>
                    </p>
                  ) : null}
                </div>
                <div className='flex flex-wrap items-center gap-3'>
                  <time
                    className='w-28 shrink-0 truncate text-xs tabular-nums text-muted-foreground'
                    data-pw='my-ban-date'
                  >
                    <TimeAgo date={ban.created_at} />
                  </time>
                  <AppealDialog
                    communityBanId={ban.id}
                    onBanUnavailable={statement =>
                      setUnavailable(prev => ({ ...prev, [ban.id]: statement }))
                    }
                  />
                </div>
              </div>
              {ban.reason ? (
                <p
                  className='mt-2 whitespace-pre-wrap break-words text-sm'
                  data-pw='my-ban-reason'
                >
                  {ban.reason}
                </p>
              ) : (
                <p
                  className='mt-2 text-sm text-muted-foreground'
                  data-pw='my-ban-no-reason'
                >
                  {t('extracted.bans.myBansClient.noReasonWasProvided_56395f77')}
                </p>
              )}
            </li>
          ))}
        </ul>
      </InfiniteScroll>
    </div>
  )
}

function uniqueBans(bans: MyActiveCommunityBan[]): MyActiveCommunityBan[] {
  return [...new Map(bans.map(ban => [ban.id, ban])).values()]
}
