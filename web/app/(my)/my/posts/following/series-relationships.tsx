'use client'
import { useState } from 'react'
import {
  getPaginatedQueryKey,
  useQueryScopedRemovals,
} from '@vouchington/api-client/paginated-list'
import { mergePageResultsById } from '@ts-shared/utils/collections'
import { ListEnd } from '@/components/shared/list-end'
import { PaginatedListFooter } from '@/components/shared/paginated-list-footer'
import { useActionFocus } from '@/hooks/use-action-focus'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import onError, { onSuccess } from '@/lib/on-error'
import { Button } from '@/components/ui/button'
import { PostContentText } from '@/components/posts/post-content-text'
import { formatAbsolute } from '@/components/shared/time-ago-format'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ListResponse } from '@/types/api-responses'
import {
  loadSeriesRelationships,
  removeSeriesRelationship,
  type SeriesRelationship,
} from '@/lib/api/client/experience-series'

const endpoint = '/api/v1/my/experience-series'

export function SeriesRelationships({
  initialData,
}: {
  initialData: ListResponse<SeriesRelationship>
}) {
  const t = useTranslations()
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError } =
    usePaginatedList(initialData, endpoint, {}, { loadPage: loadSeriesRelationships })
  const { remove: markRemoved, removedIds } = useQueryScopedRemovals(
    getPaginatedQueryKey(endpoint, {}),
  )
  const [removing, setRemoving] = useState(false)
  const { listFocus, runAction } = useActionFocus<HTMLElement>()
  const rows = mergePageResultsById(pages).filter(
    row =>
      (row.followed_at && !removedIds.has(`${row.id}:follow`)) ||
      (row.subscribed_at && !removedIds.has(`${row.id}:subscribe`)),
  )

  async function remove(id: string, predicate: 'follow' | 'subscribe') {
    setRemoving(true)
    try {
      await removeSeriesRelationship(id, predicate)
      markRemoved(`${id}:${predicate}`)
      onSuccess(t('extracted.referralLinkValidations.validationsListTable.updated_3a5ecca1'))
    } catch (err) {
      onError(err, { fallback: t('extracted.app.error.somethingWentWrong_ab827e3f') })
    } finally {
      setRemoving(false)
    }
  }
  const canLoadMore = hasNextPage && !!endCursor
  // The section goes with its last row, so the focus needs a place of its own.
  if (!rows.length && !canLoadMore) return removedIds.size ? <ListEnd /> : null
  return (
    <section
      ref={listFocus}
      className='space-y-3'
    >
      <h2
        className='text-lg font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring'
        data-focus-fallback
        tabIndex={-1}
      >
        {t('shared.experienceSeries.management')}
      </h2>
      {rows.map((row, index) => (
        <article
          key={row.id}
          aria-labelledby={`series-heading-${index}`}
          className='space-y-2 rounded-md border p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring'
          data-focus-row={row.id}
          data-focus-return
          tabIndex={-1}
        >
          <h3
            id={`series-heading-${index}`}
            className='wrap-anywhere font-medium'
          >
            {index + 1}.{' '}
            <PostContentText
              as='span'
              content={{
                text: row.title,
                declared_language: row.declared_language,
                lingua_rs_detected_language: row.lingua_rs_detected_language,
              }}
              fallback={t('shared.experienceSeries.unavailable')}
            />
          </h3>
          {(['follow', 'subscribe'] as const).map(predicate => {
            const date = predicate === 'follow' ? row.followed_at : row.subscribed_at
            return (
              date &&
              !removedIds.has(`${row.id}:${predicate}`) && (
                <div
                  key={predicate}
                  className='flex flex-wrap items-center gap-2 text-sm'
                >
                  <Button
                    variant='outline'
                    size='sm'
                    disabled={removing}
                    onClick={() => {
                      void runAction(row.id, predicate, () => remove(row.id, predicate))
                    }}
                  >
                    {predicate === 'follow'
                      ? t('shared.experienceSeries.unfollow')
                      : t('shared.experienceSeries.unsubscribe')}
                  </Button>
                  <time dateTime={date}>
                    {formatAbsolute(Date.parse(date))} {new Date(date).toISOString().slice(11, 19)}{' '}
                    UTC
                  </time>
                </div>
              )
            )
          })}
        </article>
      ))}
      <PaginatedListFooter
        canLoadMore={canLoadMore}
        loadingMore={loadingMore}
        fetchError={fetchError}
        clearError={clearError}
        loadMore={async () => {
          await loadMore()
        }}
      />
    </section>
  )
}
