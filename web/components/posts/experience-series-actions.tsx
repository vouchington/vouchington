'use client'

import { EntityBookmarkButton } from '@/components/shared/entity-bookmark-button'
import { FollowButton } from '@/components/shared/follow-button'

export function ExperienceSeriesActions({ postId }: { postId: string }) {
  return (
    <div className='flex flex-wrap gap-2'>
      <FollowButton
        entityType='experience_series'
        entityId={postId}
      />
      <EntityBookmarkButton
        entityType='experience_series'
        entityId={postId}
        preset='subscribe'
      />
    </div>
  )
}
