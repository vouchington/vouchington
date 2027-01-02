'use client'

import { useState, type ReactNode, type ComponentProps } from 'react'
import Link from 'next/link'
import { ListIcon } from 'lucide-react'
import { formatUtcDate } from '@ts-shared/utils/format'
import { NewsItemClusterList } from '@/components/news/news-item-cluster-list'
import { PostCard } from '@/components/posts/post-card'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { listHref } from '@/lib/links/entity-href'
import type { ListCardsPage, projectShares } from '@/lib/view-models/list-cards'
import type { ProfileShare } from '@/lib/api/server/user-shares'

type CardsPage = ListCardsPage | ReturnType<typeof projectShares>

function ListByline({ entry }: { entry: ListCardsPage['entries'][number] }) {
  const locale = useUiLocale()
  return (
    <div className='flex min-h-7 flex-wrap items-center gap-1 text-xs text-muted-foreground'>
      <Link
        prefetch={false}
        href={listHref(entry.list_id)}
        className='flex min-w-0 items-center gap-1 font-medium hover:text-foreground hover:underline'
      >
        <ListIcon
          aria-hidden
          className='size-4 shrink-0'
        />
        <bdi className='wrap-anywhere'>{entry.list_name}</bdi>
      </Link>
      <time dateTime={entry.created_at}>· {formatUtcDate(entry.created_at, locale)}</time>
    </div>
  )
}

type Props<T extends CardsPage> = Omit<
  ComponentProps<typeof NewsItemClusterList<T>>,
  'renderRows'
> & {
  renderShare?: (share: ProfileShare) => ReactNode
  detail?: boolean
}

export function MixedCardList<T extends CardsPage>({ renderShare, detail, ...props }: Props<T>) {
  const [hiddenPostIds, setHiddenPostIds] = useState(() => new Set<string>())
  return (
    <NewsItemClusterList<T>
      {...props}
      keepHiddenItems={detail}
      renderRows={(pages, clusters, renderArticle, view) => {
        const articles = new Map(clusters.map(cluster => [cluster.primary.id, cluster]))
        const seen = new Set<string>()
        const cards: ReactNode[] = []
        for (const page of pages) {
          for (const entry of page.entries) {
            // A profile can have distinct shares of one item. Each has its own withdrawal action.
            const key = 'share' in entry ? entry.id : `${entry.item_type}:${entry.entity_id}`
            if (seen.has(key)) continue
            seen.add(key)
            const attribution =
              'share' in entry ? renderShare?.(entry.share) : <ListByline entry={entry} />
            let card: ReactNode
            if (entry.item_type === 'unavailable') {
              card = attribution
            } else if (entry.item_type === 'rss_feed_item') {
              const cluster = articles.get(entry.entity_id)
              if (cluster) card = renderArticle(cluster, attribution)
            } else {
              const id = entry.entity_id
              const post = page.posts[id]
              const bookmarks = page.bookmarks?.[id]
              if (!post || (post.post_type !== 'comment' && hiddenPostIds.has(id))) continue
              card = (
                <PostCard
                  key={key}
                  attribution={attribution}
                  post={post}
                  commentHref={post.post_type === 'comment' ? entry.commentHref : undefined}
                  priority={cards.length === 0}
                  metrics={page.posts_metrics[id]}
                  election={page.post_elections?.[id]}
                  electionVote={page.election_votes?.[id]}
                  html={page.markdown_to_html?.[id]}
                  community={post.community_id ? page.communities?.[post.community_id] : undefined}
                  linkEmbed={page.post_link_embeds?.[id]}
                  view={!props.inline && view === 'compact' ? 'compact' : 'card'}
                  initialSaved={bookmarks?.save}
                  initialHidden={bookmarks?.hide}
                  initialRead={bookmarks?.read}
                  onHide={
                    detail
                      ? undefined
                      : postId => setHiddenPostIds(current => new Set(current).add(postId))
                  }
                />
              )
            }
            if (!card) continue
            if (renderShare)
              cards.push(
                <div
                  key={key}
                  data-focus-row={entry.id}
                  data-focus-return
                  tabIndex={-1}
                >
                  {card}
                </div>,
              )
            else if (detail)
              cards.push(
                <div
                  key={key}
                  data-pw='list-item'
                >
                  {card}
                </div>,
              )
            else cards.push(card)
          }
        }
        return cards
      }}
    />
  )
}
