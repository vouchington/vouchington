import type { NativeConsumerManifestEntry } from './types.mts'

export const ROUTES_ENGINEERING_CLAIMS = [
  {
    key: 'native.swift.routeMetadata.staffEngineeringAiCostsAiCostsDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.staffEngineeringAiCostsAiCostsTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.staffEngineeringDynamicConfigDynamicConfigDescription',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringDynamicConfigDynamicConfigTitle',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringDynamicConfigFlagsDescription',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringDynamicConfigFlagsTitle',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringPostgresqlPerformanceDescription',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringPostgresqlPerformanceTitle',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringPostgresqlPostgresqlDescription',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringPostgresqlPostgresqlTitle',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringQueuesQueuesDescription',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringQueuesQueuesTitle',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringValkeyTelemetryDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.staffEngineeringValkeyTelemetryTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.staffEngineeringValkeyValkeyDescription',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.staffEngineeringValkeyValkeyTitle',
    consumers: ['dotnet', 'swift'],
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
