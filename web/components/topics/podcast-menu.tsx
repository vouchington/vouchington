'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import { getPreference, setPreference } from '@/lib/preferences/storage'
import { podcastApps } from './podcast-links'

const preference = 'podcast-app'

export function PodcastMenu({ address }: { address: string }) {
  const t = useTranslations()
  const [apps, setApps] = useState<ReturnType<typeof podcastApps>>([])

  function prepareMenu(open: boolean) {
    if (!open) return
    const ios =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    const last = getPreference(preference)
    setApps(
      podcastApps(address, ios).toSorted(
        (a, b) => Number(b.name === last) - Number(a.name === last),
      ),
    )
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address)
      onSuccess(t('extracted.actions.linkCopied_d12860c2'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.users.shareLandingPageBanner.failedToCopyToClipboard_978a1dc5'),
      })
    }
  }

  return (
    <DropdownMenu onOpenChange={prepareMenu}>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          size='sm'
          variant='outline'
        >
          {t('shared.podcast.open')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='start'>
        {apps.map(app => (
          <DropdownMenuItem
            key={app.name}
            asChild
            onSelect={() => setPreference(preference, app.name)}
          >
            <a href={app.href}>
              {app.name === 'pocket-casts' ? t('shared.podcast.pocketCasts') : app.name}
            </a>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={copyAddress}>{t('shared.podcast.copy')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
