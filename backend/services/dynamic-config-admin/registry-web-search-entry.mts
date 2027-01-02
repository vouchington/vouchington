import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import { WEB_SEARCH_MAX_VALUES, webSearchConfig } from '@services/web-search/config'

export const webSearchRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'web-search-config',
  label: 'Web Search',
  description: 'Bounds the crawl chunks and the member activity read by each web search request.',
  config: webSearchConfig,
  access: { update_roles: ['developer'] },
  fields: {
    vouch_scan_cap: {
      description: 'Newest active vouches inspected to discover older addresses in Most trusted.',
      minValue: 1,
      maxValue: WEB_SEARCH_MAX_VALUES.vouch_scan_cap,
      integer: true,
    },
    vouch_count_cap: {
      description:
        'Largest vouch count shown for a page; a more popular page shows this number with "+".',
      minValue: 1,
      maxValue: WEB_SEARCH_MAX_VALUES.vouch_count_cap,
      integer: true,
    },
    random_cap: {
      description: 'Maximum eligible links sampled for Surprise me.',
      minValue: 1,
      maxValue: WEB_SEARCH_MAX_VALUES.random_cap,
      integer: true,
    },
    vouch_weight: {
      description: 'Trust points per distinct voucher.',
      minValue: 1,
      maxValue: WEB_SEARCH_MAX_VALUES.vouch_weight,
      integer: true,
    },
    site_weight: {
      description: 'Multiplier for the net site vote score.',
      minValue: 1,
      maxValue: WEB_SEARCH_MAX_VALUES.site_weight,
      integer: true,
    },
    chunk_cap: {
      description:
        'Maximum matching crawl chunks ranked per request; the best chunk per URL is chosen from these.',
      minValue: 1,
      maxValue: WEB_SEARCH_MAX_VALUES.chunk_cap,
      integer: true,
    },
    community_window_days: {
      description: 'Days of activity from all members searched for community links.',
      minValue: 1,
      maxValue: WEB_SEARCH_MAX_VALUES.community_window_days,
      integer: true,
    },
    following_window_days: {
      description: 'Days of activity searched for links from people the viewer follows.',
      minValue: 1,
      maxValue: WEB_SEARCH_MAX_VALUES.following_window_days,
      integer: true,
    },
  },
})
