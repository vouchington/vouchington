import { createGzipFileFromUtf8Chunks, deleteTemporaryGzipFile } from './gzip.mts'
import { buildStaticPagesStorageKey } from './generated-paths.mts'
import { putSitemapObjectFile } from './storage.mts'
import { buildSitemapUrl } from './url-builder.mts'
import { iterateUrlsetXml } from './xml-builder.mts'
import { EXPERIENCE_LANDING_PATHS } from '@ts-shared/route-classification'

/**
 * Static pages included in the sitemap (paths relative to site root).
 * Add new public pages here.
 */
const STATIC_PAGE_PATHS = [
  '/',
  '/news',
  '/stories',
  '/plans',
  '/articles',
  '/blog',
  '/channels',
  '/communities',
  '/topics',
  '/cards',
  '/domains',
  '/domains/compare',
  '/news-sources',
  '/podcast-episodes',
  '/podcasts',
  '/sources',
  '/videos',
  '/web-search',
  '/reviews',
  '/discussions',
  '/posts',
  '/experiences',
  '/referral-programs',
  '/rewards-programs',
  '/spending-categories',
  '/rewards-program-statuses',
  ...EXPERIENCE_LANDING_PATHS,
] as const

function buildStaticPageUrlEntries() {
  const now = new Date().toISOString()
  return STATIC_PAGE_PATHS.map(path => ({
    loc: buildSitemapUrl(path),
    lastmod: now,
  }))
}

export async function generateStaticPagesSitemap(): Promise<void> {
  const urls = buildStaticPageUrlEntries()

  const file = await createGzipFileFromUtf8Chunks(iterateUrlsetXml(urls))

  try {
    await putSitemapObjectFile(buildStaticPagesStorageKey(), file.filePath, {
      contentType: 'application/xml; charset=utf-8',
      contentEncoding: 'gzip',
    })
  } finally {
    await deleteTemporaryGzipFile(file.filePath)
  }
}
