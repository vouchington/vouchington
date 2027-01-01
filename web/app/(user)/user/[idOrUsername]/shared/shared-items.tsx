'use client'

import { useState } from 'react'
import { useRemovalFocus } from '@vouchington/react-focus'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { NewsItemHeading } from '@/components/feed/news-item-heading'
import { MixedCardList } from '@/components/lists/mixed-card-list'
import { EntityActionIcons } from '@/components/shared/entity-action-icons'
import { SharedByline, type ShareAttribution } from '@/components/shared/shared-byline'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader } from '@/components/ui/card'
import { deleteShare } from '@/lib/api/client/post-follower-distributions'
import type { SharesPage } from '@/lib/api/server/user-shares'
import { projectShares } from '@/lib/view-models/list-cards'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'

const RemoveIcon = EntityActionIcons.delete

export function SharedItems({
  page,
  sharer,
  inline,
  children,
  owner,
  emptyMessage,
  nextPageHref,
  nextPageLabel,
}: {
  page: SharesPage
  sharer: NonNullable<ShareAttribution['sharedByUser']>
  inline: boolean
  children: React.ReactNode
  owner: boolean
  emptyMessage: string
  nextPageHref: { pathname: string; query: { after: string; reading?: string } } | null
  nextPageLabel: string
}) {
  const t = useTranslations()
  const router = useRouter()
  const [removing, setRemoving] = useState<string | null>(null)
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set())
  const listFocus = useRemovalFocus(removing)
  const results = page.results.filter(
    item => !removed.has(item.id) && (owner || !('unavailable' in item)),
  )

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
      <MixedCardList
        inline={inline}
        data={projectShares({ ...page, results })}
        emptyState={
          nextPageHref ? null : (
            <p
              data-focus-fallback
              tabIndex={-1}
            >
              {emptyMessage}
            </p>
          )
        }
        renderShare={item => {
          const action = owner && (
            <Button
              data-focus-return
              type='button'
              variant='ghost'
              size='sm'
              disabled={removing !== null}
              onClick={() => remove(item.id)}
            >
              <RemoveIcon data-icon='trash-2' />
              <span className='sr-only sm:not-sr-only'>{t('shared.profile.remove')}</span>
            </Button>
          )
          const byline = (
            <SharedByline
              sharedByUser={sharer}
              sharedAt={item.shared_at}
              profileNote={item.note}
              action={action}
            />
          )
          if (!('unavailable' in item)) return byline
          return (
            <article>
              <Card>
                <CardHeader>
                  <NewsItemHeading reserveActionSpace>
                    {byline}
                    <CardDescription>{t('shared.profile.itemUnavailable')}</CardDescription>
                  </NewsItemHeading>
                </CardHeader>
              </Card>
            </article>
          )
        }}
      >
        {children}
      </MixedCardList>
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
