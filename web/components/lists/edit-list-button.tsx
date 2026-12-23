'use client'

import { useState, useTransition } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { List } from '@/types/api-responses'

// ast-grep-ignore: no-dynamic-server-components -- target component has 'use client'
const ListFormDialog = dynamic(() => import('./list-form-dialog'))

export function EditListButton({
  list,
}: {
  list: Pick<List, 'id' | 'name' | 'description' | 'visibility'>
}) {
  const t = useTranslations()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [refreshing, startRefresh] = useTransition()
  return (
    <>
      <Button
        type='button'
        variant='outline'
        size='sm'
        // A disabled button could not take the focus back from the form.
        aria-disabled={refreshing}
        onClick={() => {
          if (!refreshing) setOpen(true)
        }}
        data-pw='list-edit'
      >
        {t('extracted.lists.editListButton.edit_464c4ffd')}
      </Button>
      {open ? (
        <ListFormDialog
          list={list}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false)
            startRefresh(() => router.refresh())
          }}
        />
      ) : null}
    </>
  )
}
