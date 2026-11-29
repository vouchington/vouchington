import { entityRelationMetadatum } from './metadata.mts'

export function getEntityRelationUrlTables(): string[] {
  return entityRelationMetadatum.flatMap(metadata =>
    metadata.object_type === 'url' ? [metadata.table_name] : [],
  )
}

export function getEntityRelationUrlTablesWithElections(): string[] {
  return entityRelationMetadatum.flatMap(metadata =>
    metadata.object_type === 'url' && metadata.election ? [metadata.table_name] : [],
  )
}

export type UrlCrawlTier = 1 | 2

type UrlCrawlTierSource = {
  tableName: string
  urlIdColumn: 'object_id' | 'url_id'
  predicate: string
}

/** Tier 1 takes precedence when a URL matches sources from both tiers. */
export function getUrlCrawlTierSources(tier: UrlCrawlTier): UrlCrawlTierSource[] {
  const electionTables = new Set(getEntityRelationUrlTablesWithElections())
  const tables = tier === 1 ? [...electionTables] : getEntityRelationUrlTables()
  const votePredicate = tier === 1 ? 'votes_score_net > 0' : 'votes_score_net <= 0'
  const sources: UrlCrawlTierSource[] = tables.map(tableName => ({
    tableName,
    urlIdColumn: 'object_id',
    predicate: electionTables.has(tableName)
      ? `deleted_at IS NULL AND ${votePredicate}`
      : 'deleted_at IS NULL',
  }))
  if (tier === 1) {
    sources.push({
      tableName: 'user_profile_links',
      urlIdColumn: 'url_id',
      predicate: 'url_id IS NOT NULL',
    })
  }
  return sources
}
