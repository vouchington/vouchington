import { notFound } from 'next/navigation'
import { getUserRssFeedItemsCollection } from '@/lib/api/server'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'
import { PaginatedUserRssFeedItemList } from './paginated-user-rss-feed-item-list'
import { USER_RELATION_ACTIONS } from './user-relation-actions'
import { getOwnerRelationAction } from './user-relation-owner-action'
import { createUserPathname } from '@/lib/links/entity-href'
import { getTranslations } from '@/lib/i18n/get-translations'

type PageSearchParams = Record<string, string | string[] | undefined>

export async function UserHiddenRssFeedItemsRoute({
  idOrUsername,
  searchParams,
  mediaType,
  showHeading = true,
  modalPathname,
}: {
  idOrUsername: string
  searchParams: PageSearchParams
  mediaType?: 'article' | 'audio' | 'video'
  showHeading?: boolean
  modalPathname?: string
}) {
  const [t, itemsData] = await Promise.all([
    getTranslations(),
    getUserRssFeedItemsCollection(idOrUsername, 'hidden', { mediaType }),
  ])
  if (!itemsData) notFound()

  return (
    <>
      {showHeading && (
        <h1 className='sr-only'>
          {t('extracted.users.userRssFeedItemRoutes.hiddenRssItems_28d66515')}
        </h1>
      )}
      <PaginatedUserRssFeedItemList
        initialData={itemsData}
        endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/rss-feed-items/hidden`}
        params={mediaType ? { media_type: mediaType } : {}}
        emptyTitle={t('shared.emptyList.hiddenItems')}
        emptyDescription={t('shared.emptyList.hiddenItemsHint')}
        relationAction={await getOwnerRelationAction(
          idOrUsername,
          USER_RELATION_ACTIONS.rssFeedItem.hidden,
        )}
      >
        <RssFeedItemModal
          pathname={modalPathname ?? createUserPathname(idOrUsername, '/rss-feed-items/hidden')}
          searchParams={searchParams}
        />
      </PaginatedUserRssFeedItemList>
    </>
  )
}

export async function UserSavedRssFeedItemsRoute({
  idOrUsername,
  searchParams,
  mediaType,
  modalPathname,
}: {
  idOrUsername: string
  searchParams: PageSearchParams
  mediaType?: 'article' | 'audio' | 'video'
  modalPathname?: string
}) {
  const [t, itemsData] = await Promise.all([
    getTranslations(),
    getUserRssFeedItemsCollection(idOrUsername, 'saved', { mediaType }),
  ])
  if (!itemsData) notFound()

  return (
    <PaginatedUserRssFeedItemList
      initialData={itemsData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/rss-feed-items/saved`}
      params={mediaType ? { media_type: mediaType } : {}}
      emptyTitle={t('shared.emptyList.savedItems')}
      emptyDescription={t('shared.emptyList.savedItemsHint')}
      relationAction={await getOwnerRelationAction(
        idOrUsername,
        USER_RELATION_ACTIONS.rssFeedItem.saved,
      )}
    >
      <RssFeedItemModal
        pathname={modalPathname ?? createUserPathname(idOrUsername, '/rss-feed-items/saved')}
        searchParams={searchParams}
      />
    </PaginatedUserRssFeedItemList>
  )
}

export async function UserViewedRssFeedItemsRoute({
  idOrUsername,
  searchParams,
  mediaType,
  modalPathname,
}: {
  idOrUsername: string
  searchParams: PageSearchParams
  mediaType?: 'article' | 'audio' | 'video'
  modalPathname?: string
}) {
  const [t, itemsData] = await Promise.all([
    getTranslations(),
    getUserRssFeedItemsCollection(idOrUsername, 'viewed', { mediaType }),
  ])
  if (!itemsData) notFound()

  return (
    <PaginatedUserRssFeedItemList
      initialData={itemsData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/rss-feed-items/viewed`}
      params={mediaType ? { media_type: mediaType } : {}}
      emptyTitle={t('shared.emptyList.viewedItems')}
      emptyDescription={t('shared.emptyList.viewedItemsHint')}
    >
      <RssFeedItemModal
        pathname={modalPathname ?? createUserPathname(idOrUsername, '/rss-feed-items/viewed')}
        searchParams={searchParams}
      />
    </PaginatedUserRssFeedItemList>
  )
}
