import type { NativeConsumerManifestEntry } from './types.mts'

export const ROUTES_LIBRARY_CLAIMS = [
  {
    key: 'native.swift.routeMetadata.comparisonComparisonCompareDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.comparisonComparisonCompareTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.comparisonComparisonMetricsDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.comparisonComparisonMetricsTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.fediverseFediverseInstancesFediverseInstancesDescription',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.fediverseFediverseInstancesFediverseInstancesTitle',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.routeMetadata.fediverseFediverseInstancesInstanceTopicsDescription',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.fediverseFediverseInstancesInstanceTopicsTitle',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.fediverseFediverseSearchFediverseSearchDescription',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.fediverseFediverseSearchFediverseSearchTitle',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.fediverseFediverseSearchPeertubeDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.fediverseFediverseSearchPeertubeTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.libraryBookmarksBookmarkFiltersDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.libraryBookmarksBookmarkFiltersTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryBookmarksBookmarksDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryBookmarksBookmarksTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.libraryLandingPagesLandingPagesDescription',
    consumers: ['swift'],
  },
  {
    key: 'native.swift.routeMetadata.libraryLandingPagesLandingPagesTitle',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.routeMetadata.libraryLandingPagesPublicRoutesDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.libraryLandingPagesPublicRoutesTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryListsCommunitiesDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryListsCommunitiesTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryListsListsDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryListsListsTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryPlansMembershipDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryPlansMembershipTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryPlansPlansDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryPlansPlansTitle', consumers: ['swift'] },
  {
    key: 'native.swift.routeMetadata.libraryReferralsReferralActivityDescription',
    consumers: ['swift'],
  },
  { key: 'native.swift.routeMetadata.libraryReferralsReferralActivityTitle', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryReferralsReferralsDescription', consumers: ['swift'] },
  { key: 'native.swift.routeMetadata.libraryReferralsReferralsTitle', consumers: ['swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]
