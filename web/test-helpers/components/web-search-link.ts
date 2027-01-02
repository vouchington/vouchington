import type { WebSearchResultItem } from '@/types/api-responses'
function link(
  id: string,
  viewerVouchUrlId: string | null,
  count: number,
  canonicalUrlId: string | null = null,
): WebSearchResultItem {
  return {
    url: {
      __entity_type: 'url',
      id,
      url: `https://example.com/${id}`,
      pathname: `/${id}`,
      search_params: {},
      canonical_url_id: canonicalUrlId,
      hostname: null,
    },
    title: id,
    description: null,
    snippet: null,
    match_type: 'url',
    vouches: { count, count_capped: false, viewer_vouch_url_id: viewerVouchUrlId },
    endorsements: [],
  }
}
export { link }
