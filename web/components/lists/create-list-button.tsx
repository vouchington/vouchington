'use client'

import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useCreateListDialog } from './use-create-list-dialog'

export function CreateListButton() {
  const t = useTranslations()
  const { dialog, openDialog } = useCreateListDialog()
  return (
    <>
      <Button
        type='button'
        onClick={openDialog}
        data-pw='create-list-button'
      >
        <Plus data-icon='inline-start' />
        {t('extracted.lists.listFormDialog.newList_a992f172')}
      </Button>
      {dialog}
    </>
  )
}
