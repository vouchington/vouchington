import { crawlerRefreshWorkConfig } from '@services/crawlers/refresh-limits'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const crawlerRefreshRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'crawler-refresh-work-config',
  label: 'Crawler refresh work',
  description:
    'Bounded URL candidate selection during crawler retries and weekly hostname refresh.',
  config: crawlerRefreshWorkConfig,
  access: { update_roles: ['developer'] },
  fields: {
    retry_crawl_url_count: {
      description: 'Maximum alternative URL candidates considered for one hostname.',
      minValue: 1,
      maxValue: 20,
      integer: true,
    },
  },
})
