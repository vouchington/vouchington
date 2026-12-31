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
}

export function ListItemRow({ item, href }: ListItemRowProps) {
  const uiLocale = useUiLocale()
  const t = useTranslations()
  const title = item.entity_label ?? t('shared.post.untitled')
  const { read, setRead } = useReadBookmark(item.item_type, item.entity_id, item.is_read === true)
  return (
    <article
      className='flex items-center gap-3 rounded-md border px-4 py-3 text-sm data-[read=true]:bg-muted/30'
      data-pw='list-item-row'
      data-read={read || undefined}
    >
      <Badge
        variant='secondary'
        className='shrink-0'
      >
        {t(getLabelKey(item))}
      </Badge>
      <span className='min-w-0 flex-1 truncate text-sm'>
        {href ? (
          <Link
            className='hover:underline'
            href={href}
          >
            {title}
          </Link>
        ) : (
          title
        )}
      </span>
      <time
        dateTime={item.created_at}
        className='shrink-0 text-xs text-muted-foreground'
      >
        {formatUtcDate(item.created_at, uiLocale)}
      </time>
      <MarkUnreadButton
        read={read}
        onClear={() => setRead(false)}
      />
    </article>
  )
}

function getLabelKey(item: ListItem) {
  if (item.item_type === 'post') return 'shared.moderation.postEntityType'
  if (item.media_type === 'video') return 'shared.sourceKind.video'
  if (item.media_type === 'audio') return 'shared.sourceKind.podcast'
  return 'shared.postType.article'
}
