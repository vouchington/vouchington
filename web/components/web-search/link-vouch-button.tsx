'use client'

import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { useOptionalAuth } from '@/lib/auth/context'
import { buildLoginHref } from '@/lib/auth/login-url'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { LinkVouchState } from './use-link-vouches'

interface LinkVouchButtonProps {
  /** Names the link for screen readers, since a page lists many of these buttons. */
  linkName: string
  vouch: LinkVouchState
  /** Where the viewer returns after signing in. */
  returnHref: string
}

export function LinkVouchButton({ linkName, vouch, returnHref }: LinkVouchButtonProps) {
  const t = useTranslations()
  const isAuthenticated = useOptionalAuth()?.isAuthenticated ?? false
  const { count, count_capped: isCapped, viewer_vouch_url_id: vouchedUrlId } = vouch.vouches

  return (
    <div className='flex flex-wrap items-center gap-2'>
      {isAuthenticated ? (
        <Button
          type='button'
          size='touchSm'
          variant={vouchedUrlId === null ? 'outline' : 'secondary'}
          aria-pressed={vouchedUrlId !== null}
          aria-label={
            vouchedUrlId === null
              ? t('shared.webSearch.vouch.actionFor', { link: linkName })
              : t('shared.webSearch.vouch.activeFor', { link: linkName })
          }
          disabled={vouch.isSaving}
          onClick={vouch.handleToggle}
          data-pw='link-vouch-button'
        >
          {vouchedUrlId === null
            ? t('shared.webSearch.vouch.action')
            : t('shared.webSearch.vouch.active')}
        </Button>
      ) : (
        <Button
          asChild
          size='touchSm'
          variant='outline'
        >
          <Link
            href={buildLoginHref({ next: returnHref, intent: 'vote' })}
            prefetch={false}
            aria-label={t('shared.webSearch.vouch.actionFor', { link: linkName })}
            data-pw='link-vouch-login'
          >
            {t('shared.webSearch.vouch.action')}
          </Link>
        </Button>
      )}
      {count > 0 && (
        <span
          className='text-xs text-muted-foreground'
          data-pw='link-vouch-count'
        >
          {t(isCapped ? 'shared.webSearch.vouch.countCapped' : 'shared.webSearch.vouch.count', {
            count,
          })}
        </span>
      )}
    </div>
  )
}
