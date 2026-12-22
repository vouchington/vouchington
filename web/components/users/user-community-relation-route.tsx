import { notFound } from 'next/navigation'
import { getUserCommunitiesCollection } from '@/lib/api/server'
import { PaginatedUserCommunityList } from './paginated-user-community-list'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getOwnerRelationAction } from './user-relation-owner-action'
import type { RelationManagementActionConfig } from './relation-management-action'

export async function UserCommunityRelationRoute({
  idOrUsername,
  listType,
  relationAction,
}: {
  idOrUsername: string
  listType: 'saved' | 'proxy-following' | 'proxy-muted'
  relationAction: RelationManagementActionConfig
}) {
  const [t, communitiesData] = await Promise.all([
    getTranslations(),
    getUserCommunitiesCollection(idOrUsername, listType),
  ])
  if (!communitiesData) notFound()

  const ownerRelationAction = await getOwnerRelationAction(idOrUsername, relationAction)

  return (
    <PaginatedUserCommunityList
      initialData={communitiesData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/communities/${listType}`}
      relationAction={ownerRelationAction}
      emptyTitle={t('extracted.users.userCommunityRelationRoute.noListtypeCommunities_0ef91248', {
        listType: listType.replace('-', ' '),
      })}
      emptyDescription={t(
        'extracted.users.userCommunityRelationRoute.thereAreNoListtypeCommunitiesTo_fb837841',
        { listType: listType.replace('-', ' ') },
      )}
    />
  )
}
