'use client'

import { ExternalLink as ExternalLinkIcon } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { ExternalLink } from '@/components/ui/external-link'
import { blueskyComposeUrl } from '@/lib/bluesky/urls'
import { useTranslations } from '@/lib/i18n/use-translations'

interface ShareOnBlueskyMenuItemProps {
  title: string
  pathname: string
}

export function ShareOnBlueskyMenuItem({ title, pathname }: ShareOnBlueskyMenuItemProps) {
  const t = useTranslations()
  return (
    <DropdownMenuItem asChild>
      <ExternalLink
        href={blueskyComposeUrl(title, pathname)}
        data-pw='post-detail-share-bluesky'
      >
        <ExternalLinkIcon />
        {t('extracted.posts.shareOnBlueskyMenuItem.shareOnBluesky')}
      </ExternalLink>
    </DropdownMenuItem>
  )
}
