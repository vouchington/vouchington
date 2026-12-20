import { relationFirstPage } from './relation-first-page'
import { getUserPostsCollection } from '@/lib/api/server'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PaginatedUserPostRelationList } from './paginated-user-post-relation-list'
import { USER_RELATION_ACTIONS } from './user-relation-actions'
import { getOwnerRelationAction } from './user-relation-owner-action'

export async function UserPostRelationRoute({
  idOrUsername,
  listType,
}: {
  idOrUsername: string
  listType: keyof typeof USER_RELATION_ACTIONS.post
}) {
  const [t, postsData, relationAction] = await Promise.all([
    getTranslations(),
    getUserPostsCollection(idOrUsername, listType, relationFirstPage),
    getOwnerRelationAction(idOrUsername, USER_RELATION_ACTIONS.post[listType]),
  ])
  if (!postsData) throw new Error('Unable to load post collection')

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
      relationAction={relationAction}
    />
  )
}
