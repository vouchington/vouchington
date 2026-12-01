import type { NativeConsumerManifestEntry } from './types.mts'

/** Copy native clients show for STRUCTURED_DATA_FIELD_REQUIRED and STRUCTURED_DATA_INVALID. */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_60_DATA_POINT_FIELD_ERRORS = [
  {
    key: 'shared.dataPointForm.cardRequired',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.dataPointForm.bankAccountRequired',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.dataPointForm.resultRequired',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.dataPointForm.creditScoreRangeRequired',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.dataPointForm.fieldInvalid',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.dataPointForm.submitInvalid',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
