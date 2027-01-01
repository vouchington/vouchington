import type { SomeDraft } from '@/hooks/use-row-drafts'
import { majorUnitsInputValue } from '@/lib/money'
import type { EditForm } from './category-list'
import type { ListResponse } from '@/types/api-responses'
import type { SpendingCategory, SpendingFrequency, UpdateMySpendingCategoryBody } from '@/types/my'
import type { Money } from '@ts-shared/money'

export interface SpendingCategoryListOverlay {
  upserts: Map<string, SpendingCategory>
  deletedIds: Set<string>
}

export interface SpendingCategoriesManagerProps {
  initialData: ListResponse<SpendingCategory>
}

export function mergeSpendingCategoryPages(
  pages: Array<ListResponse<SpendingCategory>>,
  overlay: SpendingCategoryListOverlay,
): SpendingCategory[] {
  const categoriesById = new Map<string, SpendingCategory>()
  for (const page of pages) {
    for (const category of page.results) categoriesById.set(category.id, category)
  }
  for (const [id, category] of overlay.upserts) categoriesById.set(id, category)
  for (const deletedId of overlay.deletedIds) categoriesById.delete(deletedId)
  return [...categoriesById.values()]
}

/** Whether a kept draft holds typed text that its category does not. */
export function hasTypedCategoryDraft(
  some: SomeDraft<EditForm>,
  categories: SpendingCategory[],
  locale: string,
) {
  return some((id, draft) => {
    const category = categories.find(item => item.id === id)
    if (!category) return false
    const amount = majorUnitsInputValue(category.amount, locale)
    return draft.note !== (category.note ?? '') || draft.amount !== amount
  })
}

export function spendingCategoryEditForm(category: SpendingCategory, locale: string): EditForm {
  return {
    amount: majorUnitsInputValue(category.amount, locale),
    currency: category.amount.currency,
    spending_frequency: category.spending_frequency,
    note: category.note ?? '',
  }
}

export function buildSpendingCategoryUpdatePayload(
  original: SpendingCategory | undefined,
  amount: Money,
  spendingFrequency: SpendingFrequency,
  note: string | null,
  retry?: ReadonlySet<string>,
): UpdateMySpendingCategoryBody | undefined {
  const amountChanged =
    retry?.has('amount') ||
    !original ||
    amount.amount !== original.amount.amount ||
    amount.currency !== original.amount.currency
  const frequencyChanged =
    !original ||
    retry?.has('spending_frequency') ||
    spendingFrequency !== original.spending_frequency
  const noteChanged = !original || retry?.has('note') || note !== original.note

  if (amountChanged) {
    return {
      amount,
      ...(frequencyChanged && { spending_frequency: spendingFrequency }),
      ...(noteChanged && { note }),
    }
  }
  if (frequencyChanged) {
    return {
      spending_frequency: spendingFrequency,
      ...(noteChanged && { note }),
    }
  }
  if (noteChanged) return { note }
  return undefined
}
