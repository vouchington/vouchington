import type { NativeConsumerManifestEntry } from './types.mts'

export const SPENDING_CLAIMS = [
  {
    key: 'extracted.spendingCategories.page.manageYourSpendingCategoriesAndAmounts_72fd1919',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategories.page.spendingCategories_3ed30dfb',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.addCategoryForm.addASpendingCategory_0214ba9e',
    consumers: ['swift'],
  },
  { key: 'extracted.spendingCategoriesManager.addCategoryForm.add_9fd728c6', consumers: ['swift'] },
  {
    key: 'extracted.spendingCategoriesManager.addCategoryForm.amount_49e96d7c',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.addCategoryForm.frequency_16b6668d',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.addCategoryForm.optionalNote_951ddd37',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.addCategoryForm.searchSpendingCategories_a0c47f67',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categoryList.amount_49e96d7c',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categoryList.cancel_19766ed6',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categoryList.frequency_16b6668d',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categoryList.optionalNote_951ddd37',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categoryList.save_1509f561',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categorySummary.cancel_19766ed6',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categorySummary.confirm_eebdd24a',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categorySummary.edit_464c4ffd',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categorySummary.householdReadOnly_7898',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categorySummary.remove_9fe2f243',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.categorySummary.remove_c3812fc4',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.frequencySelect.annually_1ec9d1d5',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.spendingCategoriesManager.frequencySelect.monthly_9b11f6b7',
    consumers: ['swift', 'dotnet'],
  },
  { key: 'native.dotnet.paymentCards.authorizedUser', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.authorizedUserWithoutParent', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.bonusOn', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.bonusOnDetail', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.closedOn', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.closedOnDetail', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.creditLimit', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.creditLimitDetail', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.creditLimitValidation', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.delete', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.deleteConfirmationTitle', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.description', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.edit', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.editDetails', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.empty', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.none', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.note', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.noteDetail', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.openedOn', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.openedOnDetail', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.operationFailed', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.parentCard', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.parentCardDetail', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.retry', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.save', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.search', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.searchPlaceholder', consumers: ['dotnet'] },
  { key: 'native.dotnet.paymentCards.title', consumers: ['dotnet'] },
] as const satisfies readonly NativeConsumerManifestEntry[]
