'use client'
import { onSuccess } from '@/lib/on-error'
import { useMenuDialog } from '@/components/ui/menu-dialog'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useUnpublishFromCommunity } from './use-unpublish-from-community'
import { useTranslations } from '@/lib/i18n/use-translations'

interface UnpublishFromCommunityMenuItemProps {
  communityId: string
  postId: string
}

export function UnpublishFromCommunityMenuItem({
  communityId,
  postId,
}: UnpublishFromCommunityMenuItemProps) {
  const t = useTranslations()
  const menu = useMenuDialog()
  return (
    <DropdownMenuItem
      onSelect={() =>
        menu.open(
          <UnpublishFromCommunityDialog
            communityId={communityId}
            postId={postId}
          />,
        )
      }
      data-pw='post-unpublish-from-community-trigger'
    >
      {t('extracted.posts.unpublishFromCommunityMenuItem.unpublish_2db04a54')}
    </DropdownMenuItem>
  )
}

function UnpublishFromCommunityDialog({
  communityId,
  postId,
}: UnpublishFromCommunityMenuItemProps) {
  const t = useTranslations()
  const menu = useMenuDialog()
  const { isUnpublishing, handleUnpublish } = useUnpublishFromCommunity({ communityId, postId })

  return (
    <AlertDialog
      open
      onOpenChange={isUnpublishing ? undefined : menu.handleClose}
    >
      <AlertDialogContent data-pw='post-unpublish-from-community-dialog'>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('extracted.posts.unpublishFromCommunityMenuItem.unpublishFromCommunity_a77d2489')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              'extracted.posts.unpublishFromCommunityMenuItem.removeThisPostFromTheCommunity_721fa01a',
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isUnpublishing}>
            {t('extracted.posts.unpublishFromCommunityMenuItem.cancel_19766ed6')}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={isUnpublishing}
            onClick={e => {
              e.preventDefault()
              void handleUnpublish().then(didUnpublish => {
                if (!didUnpublish) return
                onSuccess(t('extracted.posts.unpublishFromCommunityMenuItem.unpublished_b6e07310'))
                menu.handleClose()
              })
            }}
            data-pw='post-unpublish-from-community-confirm'
          >
            {isUnpublishing
              ? t('shared.membership.unpublishing')
              : t('extracted.communities.communityAutomodActionForm.unpublish_2db04a54')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
