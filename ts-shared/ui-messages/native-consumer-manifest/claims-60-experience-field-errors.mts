import type { NativeConsumerManifestEntry } from './types.mts'

/** Copy native clients show for STRUCTURED_DATA_FIELD_REQUIRED and STRUCTURED_DATA_INVALID. */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_60_EXPERIENCE_FIELD_ERRORS = [
  {
    key: 'shared.experienceForm.cardRequired',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.experienceForm.bankAccountRequired',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.experienceForm.resultRequired',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.experienceForm.creditScoreRangeRequired',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.experienceForm.fieldInvalid',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.experienceForm.submitInvalid',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
