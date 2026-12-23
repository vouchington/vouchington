import { BadgeCheck } from 'lucide-react'
import { ExternalLink } from '@/components/ui/external-link'
import { blueskyProfileUrl } from '@/lib/bluesky/urls'
import type { useTranslations } from '@/lib/i18n/use-translations'
import type { PublicBlueskyAccount } from '@/types/bluesky-account'

interface BlueskyProfileLinkProps {
  account: PublicBlueskyAccount
  t: ReturnType<typeof useTranslations>
}

export function BlueskyProfileLink({ account, t }: BlueskyProfileLinkProps) {
  return (
    <ExternalLink
      href={blueskyProfileUrl(account.did)}
      title={t('extracted.users.blueskyProfileLink.provedOwnership')}
      className='inline-flex min-h-7 min-w-0 max-w-full items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground'
      data-pw='profile-bluesky-link'
    >
      <BadgeCheck
        aria-hidden
        className='h-4 w-4 shrink-0'
      />
      <span className='wrap-anywhere'>
        {t('extracted.users.blueskyProfileLink.handle', { handle: account.handle })}
      </span>
    </ExternalLink>
  )
}
