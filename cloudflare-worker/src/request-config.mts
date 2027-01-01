import { RSS_EDGE_CACHE_TTL_SECONDS } from '@ts-shared/cache/rss-feed-params'
import { WELL_KNOWN_PATHS } from './specification-documents.mts'

export type WorkerRequestConfig = {
  anonCacheTtlSeconds: number
  botCacheTtlSeconds: number
  rssCacheTtlSeconds: number
  sitemapCacheTtlSeconds: number
  staticCachedPaths: Set<string>
  staticCacheTtlSeconds: number
}

const ONE_DAY_SECONDS = 60 * 60 * 24

export const WORKER_REQUEST_CONFIG: WorkerRequestConfig = {
  // At most one day: retired sitemap generation files must outlive every cached index.
  sitemapCacheTtlSeconds: ONE_DAY_SECONDS,
  staticCacheTtlSeconds: ONE_DAY_SECONDS,
  botCacheTtlSeconds: ONE_DAY_SECONDS,
  anonCacheTtlSeconds: 30,
  rssCacheTtlSeconds: RSS_EDGE_CACHE_TTL_SECONDS,
  staticCachedPaths: new Set([
    '/favicon.ico',
    '/robots.txt',
    '/llms.txt',
    '/llms-full.txt',
    ...WELL_KNOWN_PATHS,
  ]),
}
