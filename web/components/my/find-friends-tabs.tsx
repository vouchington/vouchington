'use client'

import { usePathname } from 'next/navigation'
import { LinkTab, LinkTabs } from '@/components/shared/link-tabs'
import { useTranslations } from '@/lib/i18n/use-translations'
import { isActivePath } from '@/lib/utils/path'

export function FindFriendsTabs() {
  const pathname = usePathname()
  const t = useTranslations()

  return (
    <LinkTabs label={t('shared.navigation.findFriends')}>
      <LinkTab
        href='/my/friend-recommendations'
        active={pathname === '/my/friend-recommendations'}
        data-pw='find-friends-tab-suggestions'
      >
        {t('extracted.my.findFriendsTabs.suggestions_16c1d601')}
      </LinkTab>
      <LinkTab
        href='/my/friend-recommendations/dismissed'
        active={isActivePath(pathname, '/my/friend-recommendations/dismissed')}
        data-pw='find-friends-tab-dismissed'
      >
        {t('extracted.my.findFriendsTabs.dismissed_9d747277')}
      </LinkTab>
    </LinkTabs>
  )
}
