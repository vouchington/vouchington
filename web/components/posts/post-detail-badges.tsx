import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { ProvenanceBadges } from '@/components/provenance/provenance-badges'
import { TopicLabel } from '@/components/topics/topic-label'
import { communityHref, topicTabForPostType } from '@/lib/links/entity-href'
import { Lock, UserCheck, Users } from 'lucide-react'
import type { Post, PostCommunity, PostType } from '@/types/posts'

export interface PostDetailBadgeLabels {
  postType: string
  private: string
  locked: string
  followers: string
  signedIn: string
  mutual: string
}

interface ReviewRatingViewModel {
  topicId: string
  topic: NonNullable<NonNullable<Post['review_topic_ratings']>[number]['topic']>
  rating: number
  ariaLabel: string
}

interface PostDetailBadgesProps {
  categoryTopics: NonNullable<Post['post_related_topics']>
  postType: PostType
  broadcast: Post['broadcast']
  privacy: Post['privacy']
  locked: boolean
  reviewRatings: ReviewRatingViewModel[]
  community?: PostCommunity | null
  provenance?: Post['provenance']
  staffProvenance?: Post['staff_provenance']
  labels: PostDetailBadgeLabels
}

export function PostDetailBadges({
  categoryTopics,
  postType,
  broadcast,
  privacy,
  locked,
  reviewRatings,
  community,
  provenance,
  staffProvenance,
  labels,
}: PostDetailBadgesProps) {
  return (
    <div className='flex flex-wrap items-center gap-1.5'>
      <Badge
        variant={postType}
        // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from row data
        data-pw={`post-detail-type-badge-${postType}`}
      >
        {labels.postType}
      </Badge>
      <ProvenanceBadges
        testIdPrefix='post'
        provenance={provenance}
        staffProvenance={staffProvenance}
        showClient
      />
      <BroadcastBadge
        broadcast={broadcast}
        labels={labels}
      />
      {community ? (
        <Link
          href={communityHref(community)}
          prefetch={false}
          className='max-w-full'
        >
          <Badge
            variant='outline'
            className='text-xs wrap-anywhere'
          >
            <Users className='mr-1 h-3 w-3 shrink-0' />
            {community.name}
          </Badge>
        </Link>
      ) : null}
      {privacy === 'private' && (
        <Badge
          variant='outline'
          className='text-xs'
          data-pw='post-detail-badge-private'
        >
          <Lock className='mr-1 h-3 w-3 shrink-0' />
          {labels.private}
        </Badge>
      )}
      {locked && (
        <Badge
          variant='outline'
          className='text-xs'
          data-pw='post-detail-badge-locked'
        >
          <Lock
            className='mr-1 h-3 w-3 shrink-0'
            aria-hidden='true'
          />
          {labels.locked}
        </Badge>
      )}
      {postType === 'review' &&
        reviewRatings.map(r =>
          r.topic ? (
            <TopicLabel
              key={r.topicId}
              topic={r.topic}
              tab={topicTabForPostType(postType)}
              className='max-w-full text-xs wrap-anywhere'
              ariaLabel={r.ariaLabel}
            >
              <span aria-hidden='true'>
                {r.topic.name} {'★'.repeat(r.rating)}
                {'☆'.repeat(5 - r.rating)}
              </span>
            </TopicLabel>
          ) : null,
        )}
      {categoryTopics.map(t => (
        <TopicLabel
          key={t.id}
          topic={t}
          tab={topicTabForPostType(postType)}
          variant='outline'
          className='max-w-full text-xs wrap-anywhere'
        />
      ))}
    </div>
  )
}

function BroadcastBadge({
  broadcast,
  labels,
}: {
  broadcast: Post['broadcast']
  labels: PostDetailBadgeLabels
}) {
  if (broadcast === 'followers')
    return (
      <IconBadge
        icon='users'
        label={labels.followers}
      />
    )
  if (broadcast === 'users')
    return (
      <IconBadge
        icon='users'
        label={labels.signedIn}
      />
    )
  if (broadcast === 'mutual_followers') {
    return (
      <IconBadge
        icon='user-check'
        label={labels.mutual}
      />
    )
  }
  return null
}

function IconBadge({ icon, label }: { icon: 'user-check' | 'users'; label: string }) {
  const Icon = icon === 'users' ? Users : UserCheck
  return (
    <Badge
      variant='outline'
      className='text-xs'
      data-pw='post-detail-broadcast-badge'
    >
      <Icon className='mr-1 h-3 w-3 shrink-0' />
      {label}
    </Badge>
  )
}
