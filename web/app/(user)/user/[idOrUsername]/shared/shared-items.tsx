'use client'

import { useState } from 'react'
import { formatUtcDate } from '@ts-shared/utils/format'
import { useRemovalFocus } from '@vouchington/react-focus'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { EntityActionIcons } from '@/components/shared/entity-action-icons'
import { Button } from '@/components/ui/button'
import { deleteShare } from '@/lib/api/client/post-follower-distributions'
import type { SharesPage } from '@/lib/api/server/user-shares'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'

const RemoveIcon = EntityActionIcons.delete

export function SharedItems({
  items,
  owner,
  emptyMessage,
  nextPageHref,
  nextPageLabel,
}: {
  items: SharesPage['results']
  owner: boolean
  emptyMessage: string
  nextPageHref: { pathname: string; query: { after: string } } | null
  nextPageLabel: string
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const router = useRouter()
  const [removing, setRemoving] = useState<string | null>(null)
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set())
  const listFocus = useRemovalFocus(removing)
  const visible = items.filter(item => !removed.has(item.id))

  async function remove(id: string) {
    setRemoving(id)
    try {
      await deleteShare(id)
      setRemoved(previous => new Set(previous).add(id))
      onSuccess(t('shared.promptHistory.deleted'))
      router.refresh()
    } catch (err) {
      onError(err, { fallback: t('extracted.api.errorHelpers.somethingWentWrong_ab827e3f') })
    } finally {
      setRemoving(null)
    }
  }

  return (
    <div
      ref={listFocus}
      className='space-y-4'
    >
      {visible.length === 0 && !nextPageHref && (
        <p
          data-focus-fallback
          tabIndex={-1}
        >
          {emptyMessage}
        </p>
      )}
      {visible.map(item => (
        <article
          key={item.id}
          data-focus-row={item.id}
          className='space-y-2 rounded-md border p-4'
        >
          {/* The author's language is unknown; never inherit or guess it from the reader's locale. */}
          {item.note && (
            <p
              className='whitespace-pre-wrap wrap-anywhere'
              lang=''
              dir='auto'
            >
              {item.note}
            </p>
          )}
          {'unavailable' in item ? (
            <p className='font-medium'>{t('shared.profile.itemUnavailable')}</p>
          ) : (
            <Link
              data-focus-return
              className='block font-medium underline'
              href={item.path}
            >
              {item.title}
            </Link>
          )}
          <div className='flex items-center gap-2'>
            <time
              className='text-sm text-muted-foreground'
              dateTime={item.shared_at}
            >
              {formatUtcDate(item.shared_at, uiLocale)}
            </time>
            {owner && (
              <Button
                data-focus-return={'unavailable' in item ? true : undefined}
                type='button'
                variant='ghost'
                size='sm'
                disabled={removing !== null}
                onClick={() => remove(item.id)}
              >
                <RemoveIcon data-icon='trash-2' />
                {t('shared.profile.remove')}
              </Button>
            )}
          </div>
        </article>
      ))}
      {nextPageHref && (
        <Link
          data-focus-fallback
          href={nextPageHref}
        >
          {nextPageLabel}
        </Link>
      )}
    </div>
  )
}
