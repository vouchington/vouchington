export function crawlStateLane(lane: 'healthy' | 'failing') {
  return {
    kind: 'boundedIndexRead',
    relation: 'url_crawl_states',
    index: `idx_url_crawl_states__hostname_${lane}`,
    keys: ['hostname_id'],
    limitedProbe: true,
  } as const
}

export const crawlStateByUrl = {
  kind: 'boundedIndexRead',
  relation: 'url_crawl_states',
  index: 'url_crawl_states_pkey',
  keys: ['url_id'],
} as const
