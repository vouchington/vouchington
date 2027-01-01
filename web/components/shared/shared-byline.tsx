'use client'

import Link from 'next/link'
import { formatUtcDate } from '@ts-shared/utils/format'
import { ReportMenuKebab } from './report-menu-item'
import type { PublicUser } from '@/types/user'
import { UserAccountBadge } from '@/components/shared/user-account-badge'
import { userHref } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import type { ReportedNote } from '@/components/shared/reported-note'

export interface ShareAttribution {
  sharedByUser?: Pick<PublicUser, 'id' | 'username' | 'account_type'>
  sharedAt?: string
  shareNote?: ReportedNote
}

interface SharedBylineProps extends ShareAttribution {
  /** A profile share has no viewer delivery to report. */
  profileNote?: string | null
  action?: React.ReactNode
  className?: string
}

export function SharedByline({
  sharedByUser,
  sharedAt,
  shareNote,
  profileNote,
  action,
  className,
}: SharedBylineProps) {
  const note = shareNote?.text ?? profileNote
  const t = useTranslations()
  const locale = useUiLocale()
  if (!sharedByUser?.username && profileNote === undefined && !action) return null

  return (
    <div className={className}>
      {/* The 28px row centres on the 44px card menu, which sits 8px above the card's padding. */}
      <div className='flex min-h-7 items-center gap-1 text-xs text-muted-foreground'>
        <span className='min-w-0 wrap-anywhere'>
          {sharedByUser?.username && (
            <>
              <span data-pw='shared-byline-label'>
                {t('extracted.shared.sharedByline.sharedBy_09e58975')}
              </span>{' '}
              <Link
                prefetch={false}
                href={userHref(sharedByUser)}
                className='font-medium hover:text-foreground'
                data-pw='shared-byline-user-link'
              >
                @{sharedByUser.username}
              </Link>
              <UserAccountBadge
                accountType={sharedByUser.account_type}
                className='ms-1'
              />
              {sharedAt && ' · '}
            </>
          )}
          {sharedAt && <time dateTime={sharedAt}>{formatUtcDate(sharedAt, locale)}</time>}
        </span>
        {shareNote && sharedByUser && (
          <span className='-my-2 flex'>
            <ReportMenuKebab
              entityType='user'
              entityId={sharedByUser.id}
              reportedNote={shareNote}
            />
          </span>
        )}
        {action}
      </div>
      {note && (
        <p
          className='whitespace-pre-wrap wrap-anywhere text-sm'
          data-pw='share-note'
          lang=''
          dir='auto'
        >
          {note}
        </p>
      )}
    </div>
  )
}
