'use client'

import { useRef } from 'react'
import Link from 'next/link'
import * as Sentry from '@sentry/nextjs'
import { MoreHorizontal } from 'lucide-react'
import { AddToListMenuItem } from '@/components/lists/add-to-list-menu-item'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ReportMenuItem } from '@/components/shared/report-menu-item'
import { FollowerSendDialog } from '@/components/shared/follower-send-dialog'
import { useFollowerShareActions } from '@/components/shared/use-follower-share-actions'
import { createPostPathname } from '@/lib/links/entity-href'
import { getPostSlugFromType } from '@/lib/route-configs'
import { useAuth } from '@/lib/auth/context'
import { useFeatureFlags } from '@/lib/feature-flags/use-feature-flags'
import { getPostOverflowVisibility } from './post-detail-overflow-guard'
import type { PostDetailOverflowMenuProps } from './post-detail-overflow-types'
import { ShareOnBlueskyMenuItem } from './share-on-bluesky-menu-item'
import { PostManagementMenuItems } from './post-management-menu-items'
import { FollowerShareMenuItems } from './follower-share-menu-items'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { useTranslations } from '@/lib/i18n/use-translations'

export function PostDetailOverflowMenu({
  post,
  communitySlug,
  isCommunityMod,
  isPostPinned,
  onDeleted,
  onPinnedChange,
  className,
}: PostDetailOverflowMenuProps) {
  const t = useTranslations()
  const didHydrate = useDidHydrate()
  const auth = useAuth()
  const featureFlags = useFeatureFlags()
  const currentUserId = auth.currentUser?.id ?? null
  const isAuthenticated = auth.isAuthenticated
  const isOwner = currentUserId != null && currentUserId === post.created_by_id
  const isAdmin = auth.currentUser?.roles.includes('administrator') ?? false
  const {
    canAddToList,
    canShare: showShare,
    canSharePublicly,
    canReport: showReport,
    canEdit,
    canDelete: showDelete,
    canLock: showLock,
    canUnpublish: showUnpublish,
  } = getPostOverflowVisibility(post, { isAuthenticated, isOwner, isAdmin, currentUserId })

  const showBluesky = canSharePublicly && featureFlags.fediverse === true
  const showPin = !!(isCommunityMod && communitySlug && post.can_unpublish_from_community)

  const hasGroup1 = canAddToList || showShare || showBluesky
  const hasGroup2 = showReport || canEdit
  const hasGroup3 = showDelete || showLock || showUnpublish || showPin

  const hasAnyItem = hasGroup1 || hasGroup2 || hasGroup3

  const entityId = post.slug ?? post.id
  const actions = useFollowerShareActions({
    currentUserId: currentUserId,
    entityId,
    entityType: 'post',
  })
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  if (!hasAnyItem) return null

  return (
    <div className={className}>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          asChild
          ref={menuButtonRef}
        >
          <Button
            disabled={!didHydrate}
            type='button'
            variant='ghost'
            size='sm'
            className='min-h-11 min-w-11 p-0'
            aria-label={t('extracted.posts.postDetailOverflowMenu.moreActions_f8d46c25')}
            data-pw='post-detail-overflow-trigger'
          >
            <MoreHorizontal className='h-4 w-4' />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          {canAddToList && (
            <AddToListMenuItem
              itemType='post'
              entityId={post.id}
            />
          )}
          {showShare && (
            <FollowerShareMenuItems
              isSharePending={actions.isSharePending}
              onShare={actions.handleShare}
              onDeleteShare={actions.handleDeleteShare}
              onShareOpen={actions.handleShareDialogOpen}
              onSendOpen={actions.handleSendDialogOpen}
            />
          )}
          {showBluesky && (
            <ShareOnBlueskyMenuItem
              title={post.title}
              pathname={createPostPathname(getPostSlugFromType(post.post_type), post)}
            />
          )}
          {hasGroup1 && hasGroup2 && <DropdownMenuSeparator />}
          {canEdit && (
            <DropdownMenuItem asChild>
              <Link
                prefetch={false}
                href={createPostPathname(getPostSlugFromType(post.post_type), post, '/edit')}
                data-pw='post-edit-button'
              >
                {t('extracted.posts.postDetailOverflowMenu.edit_464c4ffd')}
              </Link>
            </DropdownMenuItem>
          )}
          {showReport && (
            <ReportMenuItem
              entityType='post'
              entityId={post.id}
            />
          )}
          {(hasGroup1 || hasGroup2) && hasGroup3 && <DropdownMenuSeparator />}
          <PostManagementMenuItems
            post={post}
            communitySlug={communitySlug}
            isPostPinned={isPostPinned}
            onDeleted={onDeleted}
            onPinnedChange={onPinnedChange}
            visible={{ showLock, showUnpublish, showPin, showDelete }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      {showShare && currentUserId && (
        <FollowerSendDialog
          returnFocusRef={menuButtonRef}
          open={actions.isDialogOpen}
          audience={actions.audience}
          currentUserId={currentUserId}
          sharing={actions.sharing}
          note={actions.note}
          onNoteChange={actions.handleNoteChange}
          isSendPending={actions.sharing ? actions.isSharePending : actions.isSendPending}
          selectedFollowers={actions.selectedFollowers}
          onAudienceChange={actions.handleAudienceChange}
          onOpenChange={open => actions.resetDialogState(open)}
          onSend={() =>
            (actions.sharing ? actions.handleShare() : actions.handleSend()).catch(
              Sentry.captureException,
            )
          }
          onToggleFollowerSelection={follower => actions.toggleFollowerSelection(follower)}
        />
      )}
    </div>
  )
}
