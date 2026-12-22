import type { Translator } from '@ts-shared/ui-messages'
import { getUserVouchContext } from '@/lib/api/server'
import { observeTopicRequest, topicSectionError } from '@/components/topics/topic-stream'
import { TopicSection } from '@/components/topics/topic-section'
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
  if (context) observeTopicRequest(context, 'user-vouch-context')
  const tags = asides.isVisible
    ? UserTagsAside({ userId, canManageUserTags: asides.canManageUserTags })
    : null
  if (tags) observeTopicRequest(tags, 'user-tags')
  const communities = PopularCommunitiesAside()
  observeTopicRequest(communities, 'user-popular-communities')
  const error = topicSectionError(t)

  return (
    <SequentialAsideSuspense showSkeleton={false}>
      {context && (
        <TopicSection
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
        <TopicSection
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
        <TopicSection
          request={tags}
          error={error}
          render={content => content}
        />
      )}
      <TopicSection
        request={communities}
        error={error}
        render={content => content}
      />
    </SequentialAsideSuspense>
  )
}
