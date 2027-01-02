export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { ListMediaNav } from './list-media-nav'
import type { Metadata } from 'next'
import { getList } from '@/lib/api/server/lists'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { ProvenanceBadges } from '@/components/provenance/provenance-badges'
import { ListPageActions } from './list-page-actions'
import { getListMediaTabs, TAB_MEDIA_TYPES } from './list-tabs'
import { ListItemsAccumulator } from './list-items-accumulator'
import { projectListItems } from '@/lib/view-models/list-cards'
import { FeedViewToggle } from '@/components/feed/feed-view-toggle'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'
import { isInlineNewsReading } from '@/lib/preferences/news-reading-view'
import { readerPageSize } from '@/lib/reader-page-size'
import { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'
import { HackerNewsConfigProvider } from '@/components/hacker-news/hacker-news-config-provider'
import { getTranslations } from '@/lib/i18n/get-translations'
import { listHref } from '@/lib/links/entity-href'
import { createPageMetadata, createUnlistedPageMetadata } from '@/lib/seo/metadata'
import { UnreadFilter } from '@/components/shared/unread-filter'
import { RssFeedLink } from '@/components/shared/rss-feed-link'
import nextDynamic from 'next/dynamic'
import type { EntityBookmarkButtonProps } from '@/components/shared/entity-bookmark-button'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

const EntityBookmarkButton = nextDynamic<EntityBookmarkButtonProps>(() =>
  import('@/components/shared/entity-bookmark-button').then(mod => mod.EntityBookmarkButton),
)

interface ListPageProps {
  params: Promise<{ id: string }>
  searchParams?: Promise<Record<string, string | undefined>>
}

// Metadata and the page both call this, so they build the same key for the cached read.
async function loadListPage({ params, searchParams }: ListPageProps) {
  const [{ id }, sp = {}] = await Promise.all([params, searchParams])
  const { tab } = sp
  const activeTab = tab === 'reading' || tab === 'watch' || tab === 'listen' ? tab : 'all'
  const mediaType = TAB_MEDIA_TYPES[activeTab]
  const requestedUnread = sp.unread === '1'
  const inline = isInlineNewsReading(sp)
  const limit = await readerPageSize(inline)
  const data = await getList(id, limit, mediaType, requestedUnread)
  return { id, sp, activeTab, mediaType, requestedUnread, inline, limit, data } as const
}

export async function generateMetadata(props: ListPageProps): Promise<Metadata> {
  const { data } = await loadListPage(props)
  if (!data) return {}
  const { list } = data
  const createMetadata =
    list.visibility === 'public' ? createPageMetadata : createUnlistedPageMetadata
  const metadata = createMetadata({
    title: list.name,
    description: list.description ?? undefined,
    path: listHref(list),
  })
  if (list.visibility !== 'public') return metadata
  return {
    ...metadata,
    alternates: {
      ...metadata.alternates,
      types: {
        ...metadata.alternates?.types,
        'application/rss+xml': `/rss/lists/${list.id}`,
      },
    },
  }
}

export default async function ListPage(props: ListPageProps) {
  const [t, currentUser, config, page] = await Promise.all([
    getTranslations(),
    getCurrentUser(),
    getHackerNewsConfig(),
    loadListPage(props),
  ])
  const { id, sp, activeTab, mediaType, requestedUnread, inline, limit, data } = page
  if (!data) notFound()
  const { list } = data
  const tabs = getListMediaTabs(t)
  const unread = !!currentUser && requestedUnread
  const isOwner = currentUser?.id === list.owner_user_id

  return (
    <div className='space-y-4'>
      <PathBreadcrumbs title={list.name} />
      <div className='flex flex-wrap items-start justify-between gap-4 pr-12'>
        <div
          className='wrap-anywhere'
          data-pw='list-header'
        >
          <div className='flex flex-wrap items-center gap-2'>
            <h1
              className='text-2xl font-bold'
              data-pw='list-name'
            >
              {list.name}
            </h1>
            <ProvenanceBadges
              testIdPrefix='list'
              provenance={list.provenance}
              staffProvenance={list.staff_provenance}
              showClient
            />
          </div>
          {list.description && (
            <p
              className='mt-1 whitespace-pre-line text-muted-foreground'
              data-pw='list-description'
            >
              {list.description}
            </p>
          )}
        </div>
        {isOwner && (
          <ListPageActions
            list={{
              id: list.id,
              name: list.name,
              description: list.description,
              visibility: list.visibility,
            }}
          />
        )}
        {list.visibility === 'public' && (
          <div className='flex items-center gap-2'>
            {currentUser && !isOwner && (
              <EntityBookmarkButton
                entityType='list'
                entityId={list.id}
                predicate='follow'
                size='touchSm'
                inactiveLabel={t('extracted.asides.recommendedTopicsAsideContent.follow_641d1ef6')}
                activeLabel={t('extracted.shared.followButton.following_344b4271')}
                errorLabel={t('extracted.asides.recommendedTopicsAsideContent.follow_641d1ef6')}
                data-pw='list-follow-button'
              />
            )}
            <RssFeedLink
              href={`/rss/lists/${list.id}`}
              label={t('extracted.apiKeysManager.createApiKeyForm.rssFeed_8058db69')}
              withLabel
              asButton
              data-pw='list-rss-link'
            />
          </div>
        )}
      </div>

      <ListMediaNav
        id={id}
        tabs={tabs}
        activeTab={activeTab}
        unread={unread}
        inline={inline}
        label={t('extracted.id.page.contentType_6f51cb04')}
      />

      <div className='flex items-center justify-between gap-2'>
        <Suspense>
          <UnreadFilter />
        </Suspense>
        <div className='ms-auto'>
          <FeedViewToggle inline={inline} />
        </div>
      </div>
      <HackerNewsConfigProvider initialConfig={config}>
        <ListItemsAccumulator
          activeTab={activeTab}
          initialData={projectListItems(data, () => list.name)}
          listId={id}
          listName={list.name}
          inline={inline}
          limit={limit}
          mediaType={mediaType}
          unread={unread}
        >
          <RssFeedItemModal searchParams={sp} />
        </ListItemsAccumulator>
      </HackerNewsConfigProvider>
    </div>
  )
}
