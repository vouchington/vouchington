import * as Sentry from '@sentry/nextjs'
import { notFound, redirect } from 'next/navigation'
import { observeSectionRequest } from '@/components/shared/stream-section'
import { getCommunityDetail, getCommunityPosts, getMyContributionStatus } from '@/lib/api/server'
import { getListSearchErrorMessage } from '@/lib/api/list-search-error'
import type { getCurrentUser } from '@/lib/auth/get-current-user'
import { communityHref } from '@/lib/links/entity-href'

/** The posts read needs only the slug and filters, but it must not start before the access check. */
export async function readCommunityPosts(
  slug: string,
  nextPageParams: Record<string, string | number>,
  viewer: ReturnType<typeof getCurrentUser>,
) {
  const communityData = await getCommunityDetail(slug)
  if (!communityData) notFound()
  if ('application' in communityData) redirect(`${communityHref({ slug })}/apply`)
  if (communityData.has_pending_application) return null

  const postsRequest = getCommunityPosts(slug, { searchParams: nextPageParams }).catch(
    (err: unknown) => {
      const message = getListSearchErrorMessage(err)
      if (!message) throw err
      return { error: message }
    },
  )
  observeSectionRequest(postsRequest, 'community-posts', viewer)

  const { community, membership } = communityData
  const canCreatePost =
    community.archived_at == null && membership != null && membership.removed_at == null
  const currentUser = await viewer
  const contributionRequest =
    canCreatePost && currentUser
      ? getMyContributionStatus({ action: 'discussion' }).catch((err: unknown) => {
          Sentry.captureException(err, { tags: { context: 'community-contribution' } })
          return null
        })
      : null
  return { community, postsRequest, contributionRequest }
}
