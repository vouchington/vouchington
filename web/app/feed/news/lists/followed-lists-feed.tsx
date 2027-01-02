'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { parseRssItemId, RSS_ITEM_PARAM } from '@/lib/rss-item-modal'
import { ListIcon } from 'lucide-react'
import { formatUtcDate } from '@ts-shared/utils/format'
import { EmptyState } from '@/components/shared/empty-state'
import { NewsItemClusterList } from '@/components/news/news-item-cluster-list'
import { PostCard } from '@/components/posts/post-card'
import { getPaginatedPage } from '@/lib/api/client'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { listHref } from '@/lib/links/entity-href'
import type { ListCardsPage } from '@/lib/view-models/list-cards'
import type { ListsFeedResponseBody } from '@/types/api-responses'
import { loadVisibleFeed } from './load-visible-feed'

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

export function FollowedListsFeed({
  initialData,
  maxPages,
  inline,
  limit,
  children,
}: {
  initialData: ListCardsPage
  maxPages: number
  inline: boolean
  limit: number
  children?: ReactNode
}) {
  const t = useTranslations()
  // The open article counts cursor requests itself, including pages containing only posts.
  // Leave the multi-page scan to the list's own Load more button.
  const article = parseRssItemId(useSearchParams()?.get(RSS_ITEM_PARAM))
  const [hiddenPostIds, setHiddenPostIds] = useState(() => new Set<string>())
  return (
    <NewsItemClusterList
      inline={inline}
      data={initialData}
      manual
      nextPageEndpoint='/api/v1/lists/feed'
      nextPageParams={{ limit }}
      fetchPage={(endpoint, params) =>
        loadVisibleFeed(
          after => getPaginatedPage<ListsFeedResponseBody>(endpoint, { ...params, after }),
          typeof params.after === 'string' ? params.after : undefined,
          article ? 1 : maxPages,
        )
      }
      emptyState={
        <EmptyState
          icon='inbox'
          className='text-balance'
          title={t('extracted.communities.communityListItemsList.noItemsYet_2e5bdbbd')}
          description={t('shared.feedEmpty.followLists')}
        />
      }
      renderRows={(pages, clusters, renderArticle, view) => {
        const articles = new Map(clusters.map(cluster => [cluster.primary.id, cluster]))
        const seen = new Set<string>()
        const cards: ReactNode[] = []
        for (const page of pages) {
          for (const entry of page.entries) {
            const id = entry.entity_id
            const key = `${entry.item_type}:${id}`
            if (seen.has(key)) continue
            seen.add(key)
            const attribution = <ListByline entry={entry} />
            if (entry.item_type === 'rss_feed_item') {
              const cluster = articles.get(id)
              if (cluster) cards.push(renderArticle(cluster, attribution))
              continue
            }
            const post = page.posts[id]
            const bookmarks = page.bookmarks?.[id]
            if (!post || (post.post_type !== 'comment' && hiddenPostIds.has(id))) continue
            cards.push(
              <PostCard
                key={key}
                attribution={attribution}
                post={post}
                commentHref={entry.commentHref}
                priority={cards.length === 0}
                metrics={page.posts_metrics[id]}
                election={page.post_elections?.[id]}
                electionVote={page.election_votes?.[id]}
                html={page.markdown_to_html?.[id]}
                community={post.community_id ? page.communities?.[post.community_id] : undefined}
                linkEmbed={page.post_link_embeds?.[id]}
                view={!inline && view === 'compact' ? 'compact' : 'card'}
                initialSaved={bookmarks?.save}
                initialHidden={bookmarks?.hide}
                initialRead={bookmarks?.read}
                onHide={postId => setHiddenPostIds(current => new Set(current).add(postId))}
              />,
            )
          }
        }
        return cards
      }}
    >
      {children}
    </NewsItemClusterList>
  )
}
