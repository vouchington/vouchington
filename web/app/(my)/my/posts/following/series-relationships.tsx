'use client'
import { useState } from 'react'
import onError, { onSuccess } from '@/lib/on-error'
import { Button } from '@/components/ui/button'
import { formatAbsolute } from '@/components/shared/time-ago-format'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ListResponse } from '@/types/api-responses'
import {
  loadSeriesRelationships,
  removeSeriesRelationship,
  type SeriesRelationship,
} from '@/lib/api/client/experience-series'

export function SeriesRelationships({
  initialData,
}: {
  initialData: ListResponse<SeriesRelationship>
}) {
  const t = useTranslations()
  const [rows, setRows] = useState(initialData.results)
  const [page, setPage] = useState(initialData.page_info)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setBusy(true)

    try {
      await action()
    } catch (err) {
      onError(err, { fallback: t('extracted.app.error.somethingWentWrong_ab827e3f') })
    } finally {
      setBusy(false)
    }
  }
  function remove(id: string, predicate: 'follow' | 'subscribe') {
    return run(async () => {
      await removeSeriesRelationship(id, predicate)
      onSuccess(t('extracted.referralLinkValidations.validationsListTable.updated_3a5ecca1'))
      const field = predicate === 'follow' ? 'followed_at' : 'subscribed_at'
      setRows(previous =>
        previous.flatMap(row => {
          if (row.id !== id) return [row]
          const updated = { ...row, [field]: null }
          return updated.followed_at || updated.subscribed_at ? [updated] : []
        }),
      )
    })
  }
  const after = page.has_next_page && page.end_cursor
  if (!rows.length && !after) return null
  return (
    <section className='space-y-3'>
      <h2 className='text-lg font-semibold'>{t('shared.experienceSeries.management')}</h2>
      {rows.map((row, index) => (
        <article
          key={row.id}
          aria-labelledby={`series-heading-${index}`}
          className='space-y-2 rounded-md border p-3'
        >
          <h3
            id={`series-heading-${index}`}
            className='wrap-anywhere font-medium'
          >
            {index + 1}. {row.title || t('shared.experienceSeries.unavailable')}
          </h3>
          {(['follow', 'subscribe'] as const).map(predicate => {
            const date = predicate === 'follow' ? row.followed_at : row.subscribed_at
            return (
              date && (
                <div
                  key={predicate}
                  className='flex flex-wrap items-center gap-2 text-sm'
                >
                  <Button
                    variant='outline'
                    size='sm'
                    disabled={busy}
                    onClick={() => remove(row.id, predicate)}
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
      {after && (
        <Button
          disabled={busy}
          variant='outline'
          onClick={() =>
            run(async () => {
              const next = await loadSeriesRelationships(after)
              setRows(previous => [...previous, ...next.results])
              setPage(next.page_info)
            })
          }
        >
          {t('extracted.shared.paginatedListFooter.loadMore_ac8991ef')}
        </Button>
      )}
    </section>
  )
}
