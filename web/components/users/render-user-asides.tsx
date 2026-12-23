import type { Translator } from '@ts-shared/ui-messages'
import { getUserVouchContext } from '@/lib/api/server'
import { observeSectionRequest, sectionError } from '@/components/shared/stream-section'
import { RequestSection } from '@/components/shared/request-section'
import { PopularCommunitiesAside } from '@/components/asides/popular-communities-aside'
import { SequentialAsideSuspense } from '@/components/asides/sequential-aside-suspense'
import UserVouchFollowContext from './user-vouch-follow-context'
import { UserTagsAside } from './user-tags-aside'
import { UserVouchElectionAside } from './user-vouch-election-aside'

export interface UserDetailAsides {
  isVisible: boolean
  canCreateTrustSignal: boolean
  canManageUserTags: boolean
}

export function renderUserAsides(
  userId: string,
  displayName: string,
  asides: UserDetailAsides,
  isOwner: boolean,
  t: Translator,
) {
  if (!asides.isVisible && !isOwner) {
    return (
      <SequentialAsideSuspense>
        <PopularCommunitiesAside />
      </SequentialAsideSuspense>
    )
  }

  const context = asides.isVisible ? getUserVouchContext(userId) : null
  if (context) observeSectionRequest(context, 'user-vouch-context')
  const tags = asides.isVisible
    ? UserTagsAside({ userId, canManageUserTags: asides.canManageUserTags })
    : null
  if (tags) observeSectionRequest(tags, 'user-tags')
  const communities = PopularCommunitiesAside()
  observeSectionRequest(communities, 'user-popular-communities')
  const error = sectionError(t)

  return (
    <SequentialAsideSuspense showSkeleton={false}>
      {context && (
        <RequestSection
          request={context}
          error={error}
          render={data => (
            <UserVouchElectionAside
              context={data}
              userId={userId}
              displayName={displayName}
              canCreateTrustSignal={asides.canCreateTrustSignal}
            />
          )}
        />
      )}
      {context && (
        <RequestSection
          request={context}
          error={null}
          render={data => (
            <UserVouchFollowContext
              context={data}
              t={t}
            />
          )}
        />
      )}
      {tags && (
        <RequestSection
          request={tags}
          error={error}
          render={content => content}
        />
      )}
      <RequestSection
        request={communities}
        error={error}
        render={content => content}
      />
    </SequentialAsideSuspense>
  )
}
