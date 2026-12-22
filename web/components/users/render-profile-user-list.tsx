import { notFound } from 'next/navigation'
import { canViewUserFollowList } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { streamRelationList } from './relation-first-page'
import { RequestSection } from '@/components/shared/request-section'
import { observeSectionRequest, sectionError } from '@/components/shared/stream-section'
import { getTranslations } from '@/lib/i18n/get-translations'
import { UserUserRelationRoute } from './user-user-relation-route'
import { renderUserList } from './render-user-list'

// A visible profile can still hide either collection. Only the owner bypasses that check.
export async function renderProfileUserList(props: {
  idOrUsername: string
  listType: 'following' | 'followers'
  emptyTitle: string
  emptyDescription: string
}) {
  const viewer = await getCurrentUser()
  if (viewer) {
    const target = props.idOrUsername.toLowerCase()
    const isOwner = target === viewer.id.toLowerCase() || target === viewer.username?.toLowerCase()
    if (!isOwner && !(await canViewUserFollowList(props.idOrUsername, props.listType))) notFound()
    const request = UserUserRelationRoute(props)
    observeSectionRequest(request, `profile-${props.listType}`)
    return streamRelationList(
      <RequestSection
        request={request}
        render={list => list}
        error={sectionError(await getTranslations())}
      />,
    )
  }
  const list = await renderUserList(props)
  if (!list) notFound()
  return list
}
