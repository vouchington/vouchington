import { crawlPlayback } from '@services/crawls/embed-playback'
import { write } from '@data-stores/psql'
import { EmbedPolicyError, OEmbedHttpError, type EmbedResolutionPlan } from '@vouchington/embeds'
import { resolveCrawlerOEmbed } from './embed-resolver.mts'
import { getPendingCrawlEmbed } from './get-pending.mts'

export type ResolveCrawlOEmbedResult = 'resolved' | 'skipped'

type ResolveCrawlOEmbedDependencies = {
  resolve(plan: EmbedResolutionPlan): Promise<EmbedResolutionPlan['embed']>
}

const defaultDependencies: ResolveCrawlOEmbedDependencies = {
  resolve: resolveCrawlerOEmbed,
}

/** Enriches and conditionally updates only the crawl row that produced the plan. */
export async function resolveCrawlOEmbed(
  crawlId: string,
  dependencies: ResolveCrawlOEmbedDependencies = defaultDependencies,
): Promise<ResolveCrawlOEmbedResult> {
  const pending = await getPendingCrawlEmbed(crawlId)
  if (!pending) return 'skipped'

  const plan: EmbedResolutionPlan = {
    embed: pending.metadata,
    oEmbedUrl: pending.oEmbedUrl,
  }
  let metadata = pending.metadata
  try {
    metadata = await dependencies.resolve(plan)
  } catch (err) {
    // A gone endpoint or a policy denial is deterministic: complete the row without enrichment
    // so the backfill stops re-enqueuing a URL that can never resolve.
    const gone = err instanceof OEmbedHttpError && (err.status === 404 || err.status === 410)
    if (!gone && !(err instanceof EmbedPolicyError)) throw err
  }
  const { rowCount } = await write(
    `/* resolveCrawlOEmbed */
    UPDATE crawls
    SET embed_metadata = $1, playback = $5,
        embed_oembed_resolved_at = NOW()
    WHERE id = $2
      AND url_id = $3
      AND embed_oembed_url = $4
      AND embed_oembed_resolved_at IS NULL`,
    [
      JSON.stringify(metadata),
      pending.crawlId,
      pending.urlId,
      pending.oEmbedUrl,
      crawlPlayback(metadata),
    ],
  )
  return rowCount === 0 ? 'skipped' : 'resolved'
}
