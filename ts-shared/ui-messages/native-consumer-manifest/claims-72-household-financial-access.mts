import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * A household member's consent to share their financial profile with the owner.
 * `experienceNotAllowed` stays pending: neither app can write an experience for a household member.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_72_HOUSEHOLD_FINANCIAL_ACCESS = [
  { key: 'settings.householdFinancialAccess.allow', consumers: ['dotnet', 'swift'] },
  { key: 'settings.householdFinancialAccess.allowedToast', consumers: ['dotnet', 'swift'] },
  {
    key: 'settings.householdFinancialAccess.experienceNotAllowed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  { key: 'settings.householdFinancialAccess.memberAllowed', consumers: ['dotnet', 'swift'] },
  { key: 'settings.householdFinancialAccess.memberNotAllowed', consumers: ['dotnet', 'swift'] },
  { key: 'settings.householdFinancialAccess.remove', consumers: ['dotnet', 'swift'] },
  { key: 'settings.householdFinancialAccess.removedToast', consumers: ['dotnet', 'swift'] },
  { key: 'settings.householdFinancialAccess.updateFailed', consumers: ['dotnet', 'swift'] },
  { key: 'settings.householdFinancialAccess.youAllowed', consumers: ['dotnet', 'swift'] },
  { key: 'settings.householdFinancialAccess.youNotAllowed', consumers: ['dotnet', 'swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]
