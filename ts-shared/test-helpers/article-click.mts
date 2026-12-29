// The All tab sends this exact batch. The events route test ingests it.
export const allTabBatch = {
  events: [
    {
      type: 'click',
      page_kind: 'rss_feed_item',
      page_id: '019907b7-6410-7333-8109-d31e78d2c0af',
      target_kind: 'article_url',
    },
  ],
} as const
