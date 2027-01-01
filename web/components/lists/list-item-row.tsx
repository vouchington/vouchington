'use client'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatUtcDate } from '@ts-shared/utils/format'
import { Badge } from '@/components/ui/badge'
import Link from 'next/link'
import type { ListItem } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'
import { MarkUnreadButton } from '@/components/shared/read-bookmark'
import { useReadBookmark } from '@/components/shared/use-read-bookmark'

interface ListItemRowProps {
  item: ListItem
  href?: string
  scroll?: boolean
}

export function ListItemRow({ item, href, scroll }: ListItemRowProps) {
  const uiLocale = useUiLocale()
  const t = useTranslations()
  const title = item.entity_label ?? t('shared.post.untitled')
  const { read, setRead } = useReadBookmark(item.item_type, item.entity_id, item.is_read === true)
  return (
    <article
      className='flex items-center gap-3 rounded-md border px-4 py-3 text-sm data-[read=true]:bg-muted/30 [&>button]:-my-3'
      data-pw='list-item-row'
      data-read={read || undefined}
    >
      <Badge
        variant='secondary'
        className='shrink-0'
      >
        {t(getLabelKey(item))}
      </Badge>
      <span className='line-clamp-2 min-w-0 flex-1 text-sm sm:line-clamp-1'>
        {href ? (
          <Link
            className='hover:underline'
            href={href}
            scroll={scroll}
          >
            {title}
          </Link>
        ) : (
          title
        )}
      </span>
      {/* Before the date, so dates line up across read and unread rows. */}
      <MarkUnreadButton
        read={read}
        onClear={() => setRead(false)}
      />
      <time
        dateTime={item.created_at}
        className='shrink-0 text-xs text-muted-foreground'
      >
        {formatUtcDate(item.created_at, uiLocale)}
      </time>
    </article>
  )
}

function getLabelKey(item: ListItem) {
  if (item.item_type === 'post') return 'shared.moderation.postEntityType'
  if (item.media_type === 'video') return 'shared.sourceKind.video'
  if (item.media_type === 'audio') return 'shared.sourceKind.podcast'
  return 'shared.postType.article'
}
