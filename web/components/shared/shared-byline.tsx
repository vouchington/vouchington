'use client'

import Link from 'next/link'
import { formatUtcDate } from '@ts-shared/utils/format'
import { ReportMenuKebab } from './report-menu-item'
import type { PublicUser } from '@/types/user'
import { UserAccountBadge } from '@/components/shared/user-account-badge'
import { userHref } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ReportedNote } from '@/components/shared/reported-note'

export interface ShareAttribution {
  sharedByUser?: Pick<PublicUser, 'id' | 'username' | 'account_type'>
  sharedAt?: string
  shareNote?: ReportedNote
}

interface SharedBylineProps extends ShareAttribution {
  className?: string
}

export function SharedByline({ sharedByUser, sharedAt, shareNote, className }: SharedBylineProps) {
  const t = useTranslations()
  if (!sharedByUser?.username) return null

  return (
    <div className={className}>
      {/* The 28px row centres on the 44px card menu, which sits 8px above the card's padding. */}
      <div className='flex min-h-7 items-center gap-1 text-xs text-muted-foreground'>
        <span className='min-w-0 wrap-anywhere'>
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
          {sharedAt ? ` · ${formatUtcDate(sharedAt)}` : null}
        </span>
        {shareNote && (
          <span className='-my-2 flex'>
            <ReportMenuKebab
              entityType='user'
              entityId={sharedByUser.id}
              reportedNote={shareNote}
            />
          </span>
        )}
      </div>
      {shareNote && (
        <p
          className='whitespace-pre-wrap wrap-anywhere text-sm'
          data-pw='share-note'
          lang=''
          dir='auto'
        >
          {shareNote.text}
        </p>
      )}
    </div>
  )
}
