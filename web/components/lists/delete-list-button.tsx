'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { deleteList } from '@/lib/api/client/lists'
import { useTranslations } from '@/lib/i18n/use-translations'
import { announceListChange } from '@/lib/lists/list-changes'
import onError, { onSuccess } from '@/lib/on-error'

export function DeleteListButton({ listId }: { listId: string }) {
  const t = useTranslations()
  const router = useRouter()
  const [deleting, setDeleting] = useState(false)

  async function handleDelete(event: React.MouseEvent) {
    event.preventDefault()
    if (deleting) return
    setDeleting(true)
    try {
      await deleteList(listId)
      announceListChange({ type: 'deleted', listId })
      onSuccess(t('extracted.lists.deleteListButton.listDeleted_08ef5467'))
      router.replace('/my/lists')
    } catch (err) {
      onError(err, {
        fallback: t('extracted.lists.deleteListButton.couldNotDelete_8492d943'),
        tags: { form: 'list-delete' },
      })
      setDeleting(false)
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type='button'
          variant='outline'
          size='sm'
          data-pw='list-delete'
        >
          {t('extracted.lists.deleteListButton.delete_e2d0a549')}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        onEscapeKeyDown={event => {
          // A delete in progress still finishes, so closing would look like cancelling it.
          if (deleting) event.preventDefault()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('extracted.lists.deleteListButton.deleteThisList_d12a50d2')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('extracted.lists.deleteListButton.itsPostsStay_6ab31033')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>
            {t('extracted.lists.deleteListButton.cancel_19766ed6')}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={deleting}
            onClick={handleDelete}
            data-pw='list-delete-confirm'
          >
            {deleting
              ? t('extracted.lists.deleteListButton.deleting_43b5894c')
              : t('extracted.lists.deleteListButton.delete_e2d0a549')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
