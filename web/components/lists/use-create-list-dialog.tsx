'use client'

import { useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { listHref } from '@/lib/links/entity-href'

// ast-grep-ignore: no-dynamic-server-components -- target component has 'use client'
const ListFormDialog = dynamic(() => import('./list-form-dialog'))

/** Opens the form for a new list, then shows the list that was created. */
export function useCreateListDialog(): { dialog: ReactNode; openDialog: () => void } {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  return {
    openDialog: () => setOpen(true),
    dialog: open ? (
      <ListFormDialog
        onClose={() => setOpen(false)}
        onSaved={list => {
          setOpen(false)
          // Drops the saved copy of this page, so Back shows the new list.
          router.refresh()
          router.push(listHref(list))
        }}
      />
    ) : null,
  }
}
