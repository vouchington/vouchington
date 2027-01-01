'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { useOptionalAuth } from '@/lib/auth/context'
import { buildLoginHref } from '@/lib/auth/login-url'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import type { UrlVouchSummary } from '@/types/api-responses'

interface LinkVouchButtonProps {
  urlId: string
  /** Names the link for screen readers, since a page lists many of these buttons. */
  linkName: string
  vouches: UrlVouchSummary
  /** Where the viewer returns after signing in. */
  returnHref: string
}

export function LinkVouchButton({ urlId, linkName, vouches, returnHref }: LinkVouchButtonProps) {
  const t = useTranslations()
  const isAuthenticated = useOptionalAuth()?.isAuthenticated ?? false
  const [saved, setSaved] = useState({ from: vouches, current: vouches })
  const [isSaving, setIsSaving] = useState(false)
  // A refreshed page brings newer numbers than the ones kept here.
  const current = saved.from === vouches ? saved.current : vouches
  const vouchedUrlId = current.viewer_vouch_url_id

  async function toggle() {
    setIsSaving(true)
    try {
      if (vouchedUrlId === null) await bookmarkEntity('url', urlId, 'vouch')
      else await unbookmarkEntity('url', vouchedUrlId, 'vouch')
      setSaved({
        from: vouches,
        current:
          vouchedUrlId === null
            ? { count: current.count + 1, viewer_vouch_url_id: urlId }
            : { count: Math.max(0, current.count - 1), viewer_vouch_url_id: null },
      })
    } catch (err) {
      onError(err, { fallback: t('shared.webSearch.vouch.failed') })
    } finally {
      setIsSaving(false)
    }
  }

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
          disabled={isSaving}
          onClick={toggle}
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
      {current.count > 0 && (
        <span
          className='text-xs text-muted-foreground'
          data-pw='link-vouch-count'
        >
          {t('shared.webSearch.vouch.count', { count: current.count })}
        </span>
      )}
    </div>
  )
}
