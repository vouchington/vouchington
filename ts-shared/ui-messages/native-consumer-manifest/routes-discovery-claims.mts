import type { NativeConsumerManifestEntry } from './types.mts'

export const ROUTES_DISCOVERY_CLAIMS = [
  { key: 'extracted.webSearch.page.webSearch_d04fc7d7', consumers: ['swift'], pending: true },
  { key: 'native.swift.routeMetadata.mainDomainDetailCompareDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainDomainDetailCompareTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.mainDomainDetailDomainDetailDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.mainDomainDetailDomainDetailTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainDomainsBrowseDomainsDescription', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.mainDomainsBrowseDomainsTitle',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.routeMetadata.mainDomainsBrowseSavedDomainsDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.mainDomainsBrowseSavedDomainsTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.mainSourcesBrowseImportExportDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.mainSourcesBrowseImportExportTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainSourcesBrowseSourcesDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainSourcesBrowseSourcesTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.mainTopicDetailRecommendationsDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.mainTopicDetailRecommendationsTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainTopicDetailTopicDetailDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainTopicDetailTopicDetailTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainTopicManagementImagesDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainTopicManagementImagesTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.mainTopicManagementTopicSettingsDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.mainTopicManagementTopicSettingsTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.mainTopicRecommendationsCreateEditDescription',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.mainTopicRecommendationsCreateEditTitle',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.mainTopicRecommendationsRecommendationsDescription',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.mainTopicRecommendationsRecommendationsTitle',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.mainTopicsBrowseFollowStateDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.mainTopicsBrowseFollowStateTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainTopicsBrowseTopicsDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainTopicsBrowseTopicsTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainUrlDetailSavedStateDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainUrlDetailSavedStateTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainUrlDetailUrlDetailDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainUrlDetailUrlDetailTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainUrlsBrowseUrlFiltersDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainUrlsBrowseUrlFiltersTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainUrlsBrowseUrlsDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainUrlsBrowseUrlsTitle', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.routeMetadata.mainWebSearchFiltersDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainWebSearchFiltersTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.mainWebSearchSearchResultsDescription', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.mainWebSearchSearchResultsTitle',
    consumers: ['dotnet', 'swift'],
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
