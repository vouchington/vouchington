'use client'
import { useMenuDialog } from '@/components/ui/menu-dialog'
import { List } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/lib/i18n/use-translations'
import { AddToListDialog } from './add-to-list-dialog'
import type { AddToListItemType } from './use-list-choices'

interface AddToListMenuItemProps {
  itemType: AddToListItemType
  entityId: string
}

export function AddToListMenuItem({ itemType, entityId }: AddToListMenuItemProps) {
  const t = useTranslations()
  const menu = useMenuDialog()
  return (
    <DropdownMenuItem
      onSelect={() =>
        menu.open(
          <AddToListDialog
            open
            onOpenChange={menu.handleClose}
            itemType={itemType}
            entityId={entityId}
          />,
        )
      }
      data-pw='add-to-list-menu-item'
    >
      <List className='mr-2 h-4 w-4' />
      {t('extracted.lists.addToListMenuItem.addToList_9d795f00')}
    </DropdownMenuItem>
  )
}
