import dynamic from 'next/dynamic'
import type { Post } from '@/types/posts'
import { canSharePost } from '../shareability'

// ast-grep-ignore: no-dynamic-server-components -- target component has 'use client'
const FollowerShareActions = dynamic(() =>
  import('@/components/shared/follower-share-actions').then(mod => mod.FollowerShareActions),
)

export function postCardMenu(
  post: Post,
  currentUserId: string | null,
  hideBookmarkActions: boolean | undefined,
  view: 'card' | 'compact',
  hasByline: boolean,
) {
  const shareable =
    canSharePost(post) && currentUserId != null && currentUserId !== post.created_by_id
  const onTitle = view === 'compact' && !hasByline
  const floating =
    shareable && !hideBookmarkActions && !onTitle ? (
      <div className='absolute -right-2 -top-2 z-20'>
        <FollowerShareActions
          entityType='post'
          entityId={post.slug ?? post.id}
          ownerUserId={post.created_by_id}
          compact
        />
      </div>
    ) : null
  return {
    shareable,
    floating,
    hideTitleActions: hideBookmarkActions || !onTitle,
    bylineClass: floating ? 'pr-14' : undefined,
  }
}
