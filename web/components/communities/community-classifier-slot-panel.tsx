'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import {
  claimCommunityClassifierSlot,
  releaseCommunityClassifierSlot,
} from '@/lib/api/client/community-automod'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import type { CommunityClassifierSlot } from '@/types/api-responses'

export function CommunityClassifierSlotPanel({
  slug,
  slot,
}: {
  slug: string
  slot: CommunityClassifierSlot
}) {
  const t = useTranslations()
  const router = useRouter()
  const [busy, startTransition] = useTransition()

  const pausedAtLimit = t('extracted.communities.classifierSlot.pausedAtLimit')

  function changeSlot(save: () => Promise<unknown>, success: string) {
    if (busy) return
    startTransition(async () => {
      try {
        await save()
        onSuccess(success)
      } catch (err) {
        onError(err, {
          displayMessageByCode: { CLASSIFIER_SLOT_PAUSED: pausedAtLimit },
          fallback: t('extracted.communities.classifierSlot.failed'),
        })
      }
      // Another moderator may have claimed the slot while this page was open.
      startTransition(() => router.refresh())
    })
  }

  return (
    <section className='space-y-3 rounded-md border bg-card p-4 text-sm text-card-foreground shadow-sm dark:shadow-none'>
      <div>
        <h3 className='text-lg font-semibold'>{t('extracted.communities.classifierSlot.title')}</h3>
        {slot.active && <p>{t('extracted.communities.classifierSlot.active')}</p>}
        {!slot.active && (
          <p>
            {slot.owned
              ? slot.blocked_reason === 'limit_reached'
                ? pausedAtLimit
                : t('extracted.communities.classifierSlot.pausedOwned')
              : t('extracted.communities.classifierSlot.paused')}
          </p>
        )}
        <p className='text-muted-foreground'>
          {t('extracted.communities.classifierSlot.usage', { used: slot.used, limit: slot.limit })}
        </p>
      </div>
      {slot.blocked_reason === 'membership_required' && (
        <p>{t('extracted.communities.classifierSlot.membership')}</p>
      )}
      {!slot.owned && slot.blocked_reason === 'limit_reached' && (
        <p>{t('extracted.communities.classifierSlot.limit')}</p>
      )}
      {slot.blocked_reason === 'already_active' && !slot.owned && (
        <p>{t('extracted.communities.classifierSlot.covered')}</p>
      )}
      {slot.can_claim && (
        <Button
          data-pw='classifier-slot-claim'
          disabled={busy}
          onClick={() =>
            changeSlot(
              () => claimCommunityClassifierSlot(slug),
              t('extracted.communities.classifierSlot.claimed'),
            )
          }
        >
          {t('extracted.communities.classifierSlot.claim')}
        </Button>
      )}
      {slot.can_release && (
        <div className='space-y-2'>
          {slot.active && <p>{t('extracted.communities.classifierSlot.releaseWarning')}</p>}
          <Button
            variant='outline'
            data-pw='classifier-slot-release'
            disabled={busy}
            onClick={() =>
              changeSlot(
                () => releaseCommunityClassifierSlot(slug),
                t('extracted.communities.classifierSlot.released'),
              )
            }
          >
            {t('extracted.communities.classifierSlot.release')}
          </Button>
        </div>
      )}
      {slot.can_move && (
        <div className='space-y-2'>
          <p>{t('extracted.communities.classifierSlot.moveWarning')}</p>
          <ul className='divide-y'>
            {slot.move_sources.map(source => (
              <li
                key={source.slug}
                className='flex flex-wrap items-center justify-between gap-2 py-2'
                data-pw='classifier-slot-source'
              >
                <bdi
                  lang=''
                  dir='auto'
                  className='min-w-0 wrap-anywhere'
                >
                  {source.name} (/{source.slug})
                </bdi>
                <Button
                  variant='outline'
                  data-pw='classifier-slot-move'
                  disabled={busy}
                  aria-label={t('extracted.communities.classifierSlot.moveLabel', {
                    slug: source.slug,
                  })}
                  onClick={() =>
                    changeSlot(
                      () => claimCommunityClassifierSlot(slug, source.slug),
                      t('extracted.communities.classifierSlot.moved'),
                    )
                  }
                >
                  {t('extracted.communities.classifierSlot.move')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
