import { notFound } from 'next/navigation'
import {
  getUserHostnamesCollection,
  getUserRssFeedsCollection,
  getUserTopicsCollection,
  getUserUrlsCollection,
} from '@/lib/api/server'
import { UserHostnameRelationList } from './user-hostname-relation-list'
import { PaginatedUserTopicList } from './paginated-user-topic-list'
import { UserUrlRelationList } from './user-url-relation-list'
import { USER_RELATION_ACTIONS } from './user-relation-actions'
import { getOwnerRelationAction } from './user-relation-owner-action'
import type { RelationManagementActionConfig } from './relation-management-action'
import { PaginatedUserRssFeedList } from './paginated-user-rss-feed-list'
import { getTranslations } from '@/lib/i18n/get-translations'
export { UserCommunityRelationRoute } from './user-community-relation-route'
export { UserUserRelationRoute } from './user-user-relation-route'
export {
  UserHiddenRssFeedItemsRoute,
  UserSavedRssFeedItemsRoute,
  UserViewedRssFeedItemsRoute,
} from './user-rss-feed-item-routes'
export { UserViewedRssFeedRoute } from './user-rss-feed-route'

function withTranslations<T>(data: Promise<T>) {
  return Promise.all([getTranslations(), data])
}

export async function UserTopicRelationRoute({
  idOrUsername,
  listType,
  emptyTitle,
  emptyDescription,
  relationAction,
}: {
  idOrUsername: string
  listType:
    | 'blocked'
    | 'muted'
    | 'subscribed-posts'
    | 'subscribed-news'
    | 'dismissed-recommendations'
  emptyTitle: string
  emptyDescription: string
  relationAction: RelationManagementActionConfig
}) {
  const topicsData = await getUserTopicsCollection(idOrUsername, listType)
  if (!topicsData) notFound()

  return (
    <PaginatedUserTopicList
      initialData={topicsData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/topics/${listType}`}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      relationAction={await getOwnerRelationAction(idOrUsername, relationAction)}
    />
  )
}

export async function UserRssFeedRelationRoute({
  idOrUsername,
  listType,
  feedType,
  emptyTitle,
  emptyDescription,
}: {
  idOrUsername: string
  listType: 'subscribed' | 'muted'
  feedType?: 'article' | 'podcast' | 'video' | 'mixed'
  emptyTitle?: string
  emptyDescription?: string
}) {
  const [t, feedsData] = await withTranslations(
    getUserRssFeedsCollection(idOrUsername, listType, { feedType }),
  )
  if (!feedsData) notFound()

  const ownerAction = await getOwnerRelationAction(
    idOrUsername,
    USER_RELATION_ACTIONS.rssFeed[listType],
  )

  return (
    <PaginatedUserRssFeedList
      initialData={feedsData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/rss-feeds/${listType}`}
      params={feedType ? { feed_type: feedType } : undefined}
      relationAction={ownerAction}
      emptyTitle={
        emptyTitle ??
        t('extracted.users.userRelationRoutePages.noListtypeRssFeeds_de5d4445', { listType })
      }
      emptyDescription={
        emptyDescription ??
        t('extracted.users.userRelationRoutePages.thereAreNoListtypeRssFeeds_60c7a203', {
          listType,
        })
      }
    />
  )
}

export async function UserUrlRelationRoute({ idOrUsername }: { idOrUsername: string }) {
  const [t, urlsData] = await withTranslations(getUserUrlsCollection(idOrUsername, 'saved'))
  if (!urlsData) notFound()

  return (
    <UserUrlRelationList
      initialData={urlsData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/urls/saved`}
      emptyTitle={t('extracted.users.userRelationRoutePages.noSavedLinks_09fc6dec')}
      emptyDescription={t('extracted.users.userRelationRoutePages.thereAreNoSavedLinksTo_812faaf1')}
      relationAction={await getOwnerRelationAction(idOrUsername, USER_RELATION_ACTIONS.url.saved)}
    />
  )
}

export async function UserHostnameRelationRoute({
  idOrUsername,
  listType,
}: {
  idOrUsername: string
  listType: 'blocked' | 'muted'
}) {
  const [t, hostnamesData] = await withTranslations(
    getUserHostnamesCollection(idOrUsername, listType),
  )
  if (!hostnamesData) notFound()

  return (
    <UserHostnameRelationList
      initialData={hostnamesData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/domains/${listType}`}
      emptyTitle={t('extracted.users.userRelationRoutePages.noListtypeDomains_77f913d1', {
        listType,
      })}
      emptyDescription={t(
        'extracted.users.userRelationRoutePages.thereAreNoListtypeDomainsTo_2e432993',
        { listType },
      )}
      relationAction={await getOwnerRelationAction(
        idOrUsername,
        USER_RELATION_ACTIONS.domain[listType],
      )}
    />
  )
}
