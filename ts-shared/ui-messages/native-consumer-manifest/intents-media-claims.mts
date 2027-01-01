import type { NativeConsumerManifestEntry } from './types.mts'

export const INTENTS_MEDIA_CLAIMS = [
  { key: 'extracted.intents.productMediaNews.allNewsSources_31ea4dc6', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaNews.allNews_3651c3d0', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaNews.browse_3227aa96', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaNews.followedNewsSources_dd33239b', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaNews.hiddenNews_cfa2e0e3', consumers: ['dotnet'] },
  {
    key: 'extracted.intents.productMediaNews.importExportNewsSources_bf1ec4ca',
    consumers: ['dotnet'],
  },
  { key: 'extracted.intents.productMediaNews.mutedNewsSources_ca1e1481', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaNews.newsBookmarks_911304a2', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaNews.news_69752f23', consumers: ['dotnet'] },
  {
    key: 'extracted.intents.productMediaNews.recentlyViewedNewsSources_d6a7ee60',
    consumers: ['dotnet'],
  },
  { key: 'extracted.intents.productMediaNews.recentlyViewedNews_809bc5a3', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaNews.savedNews_5b954d80', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaNews.sourceBookmarks_47e1b795', consumers: ['dotnet'] },
  {
    key: 'extracted.intents.productMediaPodcasts.allPodcastEpisodes_3dcc70fc',
    consumers: ['dotnet'],
  },
  { key: 'extracted.intents.productMediaPodcasts.allPodcasts_54007cce', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaPodcasts.browse_3227aa96', consumers: ['dotnet'] },
  {
    key: 'extracted.intents.productMediaPodcasts.episodeBookmarks_fb7f7f9d',
    consumers: ['dotnet'],
  },
  {
    key: 'extracted.intents.productMediaPodcasts.followedPodcasts_7ff90cde',
    consumers: ['dotnet'],
  },
  { key: 'extracted.intents.productMediaPodcasts.hiddenEpisodes_be7de6e2', consumers: ['dotnet'] },
  {
    key: 'extracted.intents.productMediaPodcasts.importExportPodcasts_6aff6305',
    consumers: ['dotnet'],
  },
  { key: 'extracted.intents.productMediaPodcasts.mutedPodcasts_131446ce', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaPodcasts.podcasts_6ac749b3', consumers: ['dotnet'] },
  {
    key: 'extracted.intents.productMediaPodcasts.recentlyViewedEpisodes_7bdbff30',
    consumers: ['dotnet'],
  },
  {
    key: 'extracted.intents.productMediaPodcasts.recentlyViewedPodcasts_bec02586',
    consumers: ['dotnet'],
  },
  { key: 'extracted.intents.productMediaPodcasts.savedEpisodes_a8d3fb46', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaPodcasts.sourceBookmarks_47e1b795', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaVideos.allChannels_8a422ea5', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaVideos.allVideos_1c86e601', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaVideos.browse_3227aa96', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaVideos.followedChannels_65e5681c', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaVideos.hiddenVideos_c4f904fc', consumers: ['dotnet'] },
  {
    key: 'extracted.intents.productMediaVideos.importExportChannels_8ab0e50a',
    consumers: ['dotnet'],
  },
  { key: 'extracted.intents.productMediaVideos.mutedChannels_7a774310', consumers: ['dotnet'] },
  {
    key: 'extracted.intents.productMediaVideos.recentlyViewedChannels_8b96ec27',
    consumers: ['dotnet'],
  },
  {
    key: 'extracted.intents.productMediaVideos.recentlyViewedVideos_22155e8d',
    consumers: ['dotnet'],
  },
  { key: 'extracted.intents.productMediaVideos.savedVideos_df6630ae', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaVideos.sourceBookmarks_47e1b795', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaVideos.videoBookmarks_2fe25b69', consumers: ['dotnet'] },
  { key: 'extracted.intents.productMediaVideos.videos_c9a96394', consumers: ['dotnet'] },
  {
    key: 'extracted.lib.feedRouteConfigData.newsFeed_adca3118',
    consumers: ['dotnet'],
    pending: true,
  },
  {
    key: 'extracted.lib.feedRouteConfigData.podcastEpisodesFeed_a0e2cc3f',
    consumers: ['dotnet'],
    pending: true,
  },
  {
    key: 'extracted.lib.feedRouteConfigData.videoFeed_9d4b38d8',
    consumers: ['dotnet'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
