import { householdInvitationApiFixtureCases } from './household-invitation-cases.mts'
import { nativeAccountPaginationApiFixtureCases } from './native-account-pagination-cases.mts'
import { nativeCardApiFixtureCases } from './native-card-cases.mts'
import { nativeHouseholdApiFixtureCases } from './native-household-cases.mts'
import { nativeHouseholdPaginationApiFixtureCases } from './native-household-pagination-cases.mts'
import { nativePointValuationApiFixtureCases } from './native-point-valuation-cases.mts'
import { nativeRewardsStatusApiFixtureCases } from './native-rewards-status-cases.mts'
import { nativeSpendingCategoryApiFixtureCases } from './native-spending-category-cases.mts'
import { fromCaseFile } from './resolve-case-file.mts'
import type { ResolvedApiFixtureCase } from './types.mts'

const caseRoot = 'backend/test-helpers/api-fixtures/'

export const rewardsHouseholdApiFixtureCases: ResolvedApiFixtureCase[] = [
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-spending-category-cases.mts',
    nativeSpendingCategoryApiFixtureCases,
  ),
  ...fromCaseFile(`${caseRoot}native-rewards-status-cases.mts`, nativeRewardsStatusApiFixtureCases),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-point-valuation-cases.mts',
    nativePointValuationApiFixtureCases,
  ),
  ...fromCaseFile(`${caseRoot}native-card-cases.mts`, nativeCardApiFixtureCases),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-account-pagination-cases.mts',
    nativeAccountPaginationApiFixtureCases,
  ),
  ...fromCaseFile(`${caseRoot}native-household-cases.mts`, nativeHouseholdApiFixtureCases),
  ...fromCaseFile(`${caseRoot}household-invitation-cases.mts`, householdInvitationApiFixtureCases),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-household-pagination-cases.mts',
    nativeHouseholdPaginationApiFixtureCases,
  ),
]
