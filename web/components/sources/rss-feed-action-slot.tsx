'use client'

import { useRouter } from 'next/navigation'
import nextDynamic from 'next/dynamic'
import {
  RelationManagementAction,
  type RelationManagementActionConfig,
} from '@/components/users/relation-management-action'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ViewRssFeed } from '@/types/rss-feeds'
import type { FollowButton as FollowButtonComponent } from '@/components/shared/follow-button'

const FollowButton = nextDynamic<Parameters<typeof FollowButtonComponent>[0]>(() =>
  import('@/components/shared/follow-button').then(m => ({ default: m.FollowButton })),
)

export type RssFeedListItemAction =
  | { kind: 'follow' }
  | { kind: 'relation'; config: RelationManagementActionConfig; onRemoved?: (id: string) => void }

interface RssFeedActionSlotProps {
  feed: ViewRssFeed
  action: RssFeedListItemAction
  isFollowing: boolean
  isFollowingTopic: boolean
  refreshOnUnfollow?: boolean
}

export function RssFeedActionSlot({
  feed,
  action,
  isFollowing,
  isFollowingTopic,
  refreshOnUnfollow = false,
}: RssFeedActionSlotProps) {
  const t = useTranslations()
  const router = useRouter()

  if (action.kind === 'relation') {
    const handleRemoved = action.onRemoved
    return (
      // ast-grep-ignore: web-relation-action-needs-row -- PaginatedUserRssFeedList, which passes this action, puts the feed in a RelationRow
      <RelationManagementAction
        entityId={feed.id}
        config={action.config}
        onRemoved={handleRemoved}
      />
    )
  }

  return (
    <>
      <FollowButton
        entityType='rss_feed'
        entityId={feed.id}
        isFollowing={isFollowing}
        inactiveLabel={t('extracted.topics.topicDetailHeader.followSource_b91a62b0')}
        activeLabel={t('extracted.topics.topicDetailHeader.followingSource_61443d49')}
        data-pw='source-list-follow-source-button'
        onChange={refreshOnUnfollow ? (active: boolean) => !active && router.refresh() : undefined}
      />
      <FollowButton
        entityType='topic'
        entityId={feed.topic.id}
        isFollowing={isFollowingTopic}
        inactiveLabel={t('extracted.topics.topicDetailHeader.followTopic_afc9d3f8')}
        activeLabel={t('extracted.topics.topicDetailHeader.followingTopic_e101254e')}
        data-pw='source-list-follow-topic-button'
      />
    </>
  )
}
