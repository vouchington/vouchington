'use client'

import { PublicVouchNote } from './public-vouch-note'
import type { MessageKey } from '@ts-shared/ui-messages'
import { UserLink } from '@/components/users/user-link'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { LinkEndorsement } from '@/types/api-responses'

const SIGNAL_LABELS: Record<LinkEndorsement['signal'], MessageKey> = {
  vouched: 'shared.webSearch.signals.vouched',
  posted: 'shared.webSearch.signals.posted',
  upvoted: 'shared.webSearch.signals.upvoted',
  shared: 'shared.webSearch.signals.shared',
  listed: 'shared.webSearch.signals.listed',
}

/** Says why a link is listed. Only followed people are named. */
export function LinkEndorsements({ endorsements }: { endorsements: LinkEndorsement[] }) {
  const t = useTranslations()
  if (endorsements.length === 0) return null

  return (
    <ul
      className='flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground'
      data-pw='link-endorsements'
    >
      {endorsements.map(({ signal, users }) => {
        const separate = signal === 'vouched' && users.some(user => user.vouch_note)
        return (
          <li
            key={signal}
            className='min-w-0 wrap-anywhere'
          >
            {t(SIGNAL_LABELS[signal])}{' '}
            {users.length === 0
              ? t('shared.webSearch.signals.members')
              : users.map((user, index) => (
                  <span
                    key={user.id}
                    className={separate ? 'block min-w-0' : undefined}
                  >
                    {!separate && index > 0 && ', '}
                    <UserLink
                      user={user}
                      tab={signal === 'vouched' ? 'vouched' : undefined}
                      className={cn(
                        'font-medium text-foreground hover:underline',
                        separate && 'inline-flex min-h-6 items-center',
                      )}
                    />
                    {signal === 'vouched' && user.vouch_note && (
                      <PublicVouchNote
                        authorId={user.id}
                        note={user.vouch_note}
                      />
                    )}
                  </span>
                ))}
          </li>
        )
      })}
    </ul>
  )
}
