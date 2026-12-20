import { notFound } from 'next/navigation'
import { getUserPostsCollection } from '@/lib/api/server'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PaginatedUserPostRelationList } from './paginated-user-post-relation-list'
import { USER_RELATION_ACTIONS } from './user-relation-actions'
import { getOwnerRelationAction } from './user-relation-owner-action'

const savedPostsFirstPage = { limit: 25 }

export async function UserPostRelationRoute({
  idOrUsername,
  listType,
}: {
  idOrUsername: string
  listType: keyof typeof USER_RELATION_ACTIONS.post
}) {
  const [t, postsData] = await Promise.all([
    getTranslations(),
    listType === 'saved'
      ? getUserPostsCollection(idOrUsername, listType, savedPostsFirstPage)
      : getUserPostsCollection(idOrUsername, listType),
  ])
  if (!postsData) notFound()

  return (
    <PaginatedUserPostRelationList
      data={postsData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/posts/${encodeURIComponent(listType)}`}
      emptyTitle={t('extracted.users.userRelationRoutePages.noListtypePosts_995c9d7c', {
        listType,
      })}
      emptyDescription={t(
        'extracted.users.userRelationRoutePages.thereAreNoListtypePostsTo_418299bb',
        { listType },
      )}
      relationAction={await getOwnerRelationAction(
        idOrUsername,
        USER_RELATION_ACTIONS.post[listType],
      )}
    />
  )
}
