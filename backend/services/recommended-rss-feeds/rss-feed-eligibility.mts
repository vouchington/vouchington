/** Caller joins rss_feeds as rf. */
export const rssFeedEligibilitySql = `
  rf.deleted_at IS NULL
  AND rf.is_enabled = TRUE
  AND rf.is_discoverable = TRUE
`
