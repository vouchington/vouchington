'use client'

import { useState } from 'react'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useRowFocus } from '@vouchington/react-focus'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { AddCategoryForm } from './spending-categories-manager/add-category-form'
import { CategoryListPagination } from './spending-categories-manager/category-list-pagination'
import {
  hasTypedCategoryDraft,
  mergeSpendingCategoryPages,
  type SpendingCategoriesManagerProps,
} from './spending-categories-manager/categories-state'
import { useSpendingCategoryManagement } from './spending-categories-manager/use-spending-category-management'
import { useSpendingCategoryPagination } from './spending-categories-manager/use-spending-category-pagination'
import type { SpendingCategory } from '@/types/my'

export function SpendingCategoriesManager({ initialData }: SpendingCategoriesManagerProps) {
  const uiLocale = useUiLocale()
  const pagination = useSpendingCategoryPagination(initialData)
  const [upserts, setUpserts] = useState(new Map<string, SpendingCategory>())
  const [deletedIds, setDeletedIds] = useState(new Set<string>())
  const categories = mergeSpendingCategoryPages(pagination.pages, { upserts, deletedIds })
  const management = useSpendingCategoryManagement({
    categories,
    setDeletedIds,
    setUpserts,
  })
  const rowFocus = useRowFocus({
    editingId: management.editingId,
    confirmingId: management.confirmingDeleteId,
  })
  const handleStartEdit = management.startEdit
  const handleCancelEdit = management.discardEdit
  return (
    <div
      ref={rowFocus}
      className='space-y-4'
      data-pw='spending-categories-manager'
    >
      <CategoryListPagination
        pagination={pagination}
        categories={categories}
        confirmingDeleteId={management.confirmingDeleteId}
        editForm={management.editForm}
        editingId={management.editingId}
        loadingIds={management.loadingIds}
        onDelete={management.handleDelete}
        onSave={management.handleSave}
        onStartEdit={handleStartEdit}
        setConfirmingDeleteId={management.setConfirmingDeleteId}
        setEditForm={management.setEditForm}
        onCancelEdit={handleCancelEdit}
      />
      <UnsavedChangesGuard
        dirty={hasTypedCategoryDraft(management.someDraft, categories, uiLocale)}
      />
      <AddCategoryForm
        loading={management.loadingIds.has('add')}
        newAmount={management.newAmount}
        newCurrency={management.newCurrency}
        newCategoryId={management.newCategoryId}
        newCategoryLabel={management.newCategoryLabel}
        newFrequency={management.newFrequency}
        newNote={management.newNote}
        onAdd={management.handleAdd}
        setNewAmount={management.setNewAmount}
        setNewCurrency={management.setNewCurrency}
        setNewCategoryId={management.setNewCategoryId}
        setNewCategoryLabel={management.setNewCategoryLabel}
        setNewFrequency={management.setNewFrequency}
        setNewNote={management.setNewNote}
      />
    </div>
  )
}
