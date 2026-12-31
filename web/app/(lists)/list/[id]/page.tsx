export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import Link from 'next/link'
import type { Metadata } from 'next'
import { getList, getListItems } from '@/lib/api/server/lists'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { ProvenanceBadges } from '@/components/provenance/provenance-badges'
import { ListPageActions } from './list-page-actions'
import { ListItemsAccumulator } from './list-items-accumulator'
import { getTranslations } from '@/lib/i18n/get-translations'
import { listHref } from '@/lib/links/entity-href'
import { createPageMetadata, createUnlistedPageMetadata } from '@/lib/seo/metadata'
import { UnreadFilter } from '@/components/shared/unread-filter'
import { RssFeedLink } from '@/components/shared/rss-feed-link'
import nextDynamic from 'next/dynamic'
import type { EntityBookmarkButtonProps } from '@/components/shared/entity-bookmark-button'

const EntityBookmarkButton = nextDynamic<EntityBookmarkButtonProps>(() =>
  import('@/components/shared/entity-bookmark-button').then(mod => mod.EntityBookmarkButton),
)

type Translate = Awaited<ReturnType<typeof getTranslations>>

const TAB_MEDIA_TYPES: Record<string, string | undefined> = {
  reading: 'article',
  watch: 'video',
  listen: 'audio',
}

function getTabs(t: Translate) {
  return [
    { key: 'all', label: t('extracted.id.page.all_1d2e3f4a') },
    { key: 'reading', label: t('extracted.id.page.reading_5b6c7d8e') },
    { key: 'watch', label: t('extracted.id.page.watch_9f0a1b2c') },
    { key: 'listen', label: t('extracted.id.page.listen_3d4e5f6a') },
  ] as const
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  const data = await getList(id)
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

export default async function ListPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<{ tab?: string; after?: string; unread?: string }>
}) {
  const [{ id }, sp] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({} as { tab?: string; after?: string; unread?: string }),
  ])
  const [t, currentUser, listData] = await Promise.all([
    getTranslations(),
    getCurrentUser(),
    getList(id),
  ])
  if (!listData) notFound()
  const { list } = listData

  const tabs = getTabs(t)
  const rawTab = sp.tab ?? 'all'
  const activeTab = tabs.some(tab => tab.key === rawTab)
    ? (rawTab as (typeof tabs)[number]['key'])
    : 'all'
  const mediaType = TAB_MEDIA_TYPES[activeTab]
  const unread = !!currentUser && sp.unread === '1'
  const itemsData = await getListItems(id, {
    searchParams: { media_type: mediaType, read: unread ? false : undefined },
  })
  const isOwner = currentUser?.id === list.owner_user_id

  return (
    <div className='space-y-4'>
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

      <nav
        className='flex gap-1 border-b'
        aria-label={t('extracted.id.page.contentType_6f51cb04')}
        data-pw='list-tabs'
      >
        {tabs.map(tab => {
          const query = new URLSearchParams()
          if (tab.key !== 'all') query.set('tab', tab.key)
          if (unread) query.set('unread', '1')
          const href = query.size ? `/list/${id}?${query}` : `/list/${id}`
          const isActive = activeTab === tab.key
          return (
            <Link
              key={tab.key}
              href={href}
              prefetch={false}
              className={`px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? 'border-b-2 border-primary text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              // oxlint-disable-next-line no-mistakes/playwright-literals -- static template over finite tab key enum
              data-pw={`list-tab-${tab.key}`}
              aria-current={isActive ? 'page' : undefined}
            >
              {tab.label}
            </Link>
          )
        })}
      </nav>

      <Suspense>
        <UnreadFilter />
      </Suspense>
      <ListItemsAccumulator
        activeTab={activeTab}
        initialData={itemsData}
        listId={id}
        mediaType={mediaType}
        unread={unread}
      />
    </div>
  )
}
