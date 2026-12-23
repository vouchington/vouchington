import type { NativeConsumerManifestEntry } from './types.mts'

/** A household member's consent to share their financial profile with the owner. */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_72_HOUSEHOLD_FINANCIAL_ACCESS = [
  { key: 'settings.householdFinancialAccess.allow', consumers: ['dotnet', 'swift'], pending: true },
  {
    key: 'settings.householdFinancialAccess.allowedToast',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'settings.householdFinancialAccess.experienceNotAllowed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'settings.householdFinancialAccess.memberAllowed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'settings.householdFinancialAccess.memberNotAllowed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'settings.householdFinancialAccess.remove',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'settings.householdFinancialAccess.removedToast',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'settings.householdFinancialAccess.updateFailed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'settings.householdFinancialAccess.youAllowed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'settings.householdFinancialAccess.youNotAllowed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
