'use client'

import { useMenuDialog } from '@/components/ui/menu-dialog'
import { fetchEntityRelations } from '@/lib/api/client/entity-relations'
import { Tag } from 'lucide-react'
import { ManageTagsDialog } from '@/components/tags/manage-tags-dialog'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/lib/i18n/use-translations'

interface ManageCategoriesMenuItemProps {
  entityId: string
}

export function ManageCategoriesMenuItem({ entityId }: ManageCategoriesMenuItemProps) {
  const t = useTranslations()

  const menu = useMenuDialog()
  return (
    <DropdownMenuItem
      onSelect={() =>
        menu.open(
          <ManageTagsDialog
            entityType='rss_feed_item'
            entityId={entityId}
            predicate='category'
            objectType='topic'
            label={t('extracted.feed.manageCategoriesMenuItem.category_292c06f0')}
            heading={t('extracted.feed.manageCategoriesMenuItem.category_292c06f0')}
            dialogTitle={t('extracted.feed.manageCategoriesMenuItem.manageCategories_49cf9ec6')}
            triggerLabel={t('extracted.feed.manageCategoriesMenuItem.manageCategories_49cf9ec6')}
            dialogDescription={t(
              'extracted.feed.manageCategoriesMenuItem.addOrRemoveCategoryTopicsFor_cdacf600',
            )}
            initialRelations={fetchEntityRelations('rss_feed_item', entityId, 'category', 'topic', {
              sort: 'best',
            })}
            onClose={menu.handleClose}
            loadingText={t('extracted.feed.manageCategoriesMenuItem.loading_47d2a515')}
            errorText={t('extracted.feed.manageCategoriesMenuItem.errorLoadingCategories_a400f101')}
          />,
        )
      }
      data-pw='manage-categories-menu-item'
    >
      <Tag className='h-4 w-4' />
      {t('extracted.feed.manageCategoriesMenuItem.manageCategories_49cf9ec6')}
    </DropdownMenuItem>
  )
}
