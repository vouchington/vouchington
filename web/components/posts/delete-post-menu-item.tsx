'use client'
import { useMenuDialog } from '@/components/ui/menu-dialog'

import { Trash2 } from 'lucide-react'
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
import { useDeletePost } from './use-delete-post'
import { useTranslations } from '@/lib/i18n/use-translations'

interface DeletePostMenuItemProps {
  onDeleted?: () => void
  expectedRemoved?: boolean
  postIdOrSlug: string
}

export function DeletePostMenuItem({
  onDeleted,
  postIdOrSlug,
  expectedRemoved,
}: DeletePostMenuItemProps) {
  const t = useTranslations()
  const menu = useMenuDialog()
  return (
    <DropdownMenuItem
      className='text-destructive focus:text-destructive'
      onSelect={() =>
        menu.open(
          <DeletePostDialog
            postIdOrSlug={postIdOrSlug}
            onDeleted={onDeleted}
            expectedRemoved={expectedRemoved}
          />,
        )
      }
      data-pw='post-delete-trigger'
    >
      <Trash2 className='h-4 w-4' />
      {t('extracted.posts.deletePostMenuItem.delete_e2d0a549')}
    </DropdownMenuItem>
  )
}

function DeletePostDialog({ onDeleted, postIdOrSlug, expectedRemoved }: DeletePostMenuItemProps) {
  const t = useTranslations()
  const menu = useMenuDialog()
  const { isDeleting, handleDelete } = useDeletePost(
    postIdOrSlug,
    () => {
      menu.handleClose()
      onDeleted?.()
    },
    menu.handleClose,
    expectedRemoved,
  )

  return (
    <AlertDialog
      open
      onOpenChange={isDeleting ? undefined : menu.handleClose}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('extracted.posts.deletePostMenuItem.deletePost_e139251e')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('extracted.posts.deletePostMenuItem.areYouSureYouWantTo_851854c3')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>
            {t('extracted.posts.deletePostMenuItem.cancel_19766ed6')}
          </AlertDialogCancel>
          <AlertDialogAction
            className='bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90'
            disabled={isDeleting}
            onClick={e => {
              e.preventDefault()
              void handleDelete()
            }}
            data-pw='post-delete-confirm'
          >
            {isDeleting
              ? t('extracted.posts.deletePostMenuItem.deleting_685ecb98')
              : t('extracted.posts.deletePostMenuItem.delete_e2d0a549')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
