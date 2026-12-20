import { CommunityModeratorsAside } from '@/components/communities/community-moderators-aside'
import { loadCommunityRoleMembers } from './load-community-role-members'

export async function CommunityRoster({ slug }: { slug: string }) {
  const [owners, moderators] = await Promise.all([
    loadCommunityRoleMembers(slug, 'owner'),
    loadCommunityRoleMembers(slug, 'moderator'),
  ])
  return (
    <CommunityModeratorsAside
      owners={owners}
      moderators={moderators}
    />
  )
}
