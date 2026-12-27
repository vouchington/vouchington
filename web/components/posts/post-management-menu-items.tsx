'use client'

import { DeletePostMenuItem } from './delete-post-menu-item'
import { PinCommunityPostMenuItem } from './pin-community-post-menu-item'
import type { PostDetailOverflowMenuProps } from './post-detail-overflow-types'
import { PostLockMenuItem } from './post-lock-menu-item'
import { UnpublishFromCommunityMenuItem } from './unpublish-from-community-menu-item'

interface PostManagementMenuItemsProps extends Pick<
  PostDetailOverflowMenuProps,
  'post' | 'communitySlug' | 'isPostPinned' | 'onDeleted' | 'onPinnedChange'
> {
  visible: { showLock: boolean; showUnpublish: boolean; showPin: boolean; showDelete: boolean }
}

export function PostManagementMenuItems({
  post,
  communitySlug,
  isPostPinned,
  onDeleted,
  onPinnedChange,
  visible,
}: PostManagementMenuItemsProps) {
  return (
    <>
      {visible.showLock && (
        <PostLockMenuItem
          postIdOrSlug={post.slug ?? post.id}
          lockedAt={post.locked_at}
        />
      )}
      {visible.showUnpublish && post.community_id != null && (
        <UnpublishFromCommunityMenuItem
          communityId={post.community_id}
          postId={post.id}
        />
      )}
      {visible.showPin && communitySlug && (
        <PinCommunityPostMenuItem
          postId={post.id}
          communitySlug={communitySlug}
          isPinned={isPostPinned ?? false}
          onPinnedChange={onPinnedChange}
        />
      )}
      {visible.showDelete && (
        <DeletePostMenuItem
          onDeleted={onDeleted}
          expectedRemoved={post.removed_from_community}
          postIdOrSlug={post.slug ?? post.id}
        />
      )}
    </>
  )
}
