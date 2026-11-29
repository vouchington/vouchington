import { getUrlCrawlTierSources, type UrlCrawlTier } from '@services/entity-relations/url-tables'

export const URL_CRAWL_TIER_AGE_DAYS = { 1: 7, 2: 30 } as const satisfies Record<
  UrlCrawlTier,
  number
>

export function buildUrlCrawlTierMembershipSql(
  tier: UrlCrawlTier,
  urlId: 'bw.url_id' | 'u.id',
): string {
  return getUrlCrawlTierSources(tier)
    .map(
      ({ tableName, urlIdColumn, predicate }) =>
        `EXISTS (SELECT 1 FROM "${tableName}" WHERE ${urlIdColumn} = ${urlId} AND ${predicate})`,
    )
    .join(' OR ')
}
