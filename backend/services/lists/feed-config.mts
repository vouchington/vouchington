import { DynamicConfig } from '@data-stores/valkey'

export const listFeedConfig = new DynamicConfig({
  key: 'list-feed-config',
  fieldTypes: { max_feed_candidates: 'number' },
  defaultFields: { max_feed_candidates: 100 },
})
