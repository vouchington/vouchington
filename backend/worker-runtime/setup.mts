import { warmUpEmbeddingBloomFilter } from '@services/embeddings'
import {
  warmUpUrlBlocklistBloomFilter,
  warmUpEmailBlocklistBloomFilter,
} from '@services/urls-domains-blacklist'
import { warmUpEntityCacheBloomFilters } from '@services/entity-cache/backfill-bloom-filter'
import { warmUpApiKeyBloomFilter } from '@services/api-keys'
import { sweepBookmarkBloomFiltersMissingTtl } from '@services/bloom-filter-maintenance'
import onError from '@modules/on-error'
import { assertVertexEnvironment } from '@modules/vertex'
import { isDeployedEnvironment } from '@ts-shared/deploy-environment'

export async function setup(): Promise<void> {
  if (!process.env.API_KEY_CHECKSUM_SECRET) {
    throw new Error('API_KEY_CHECKSUM_SECRET is not set — worker cannot start without it')
  }
  if (isDeployedEnvironment()) assertVertexEnvironment()
  warmUpApiKeyBloomFilter().catch((err: unknown) => {
    onError(err instanceof Error ? err : new Error(String(err)))
  })
  // Not a readiness dependency — fire-and-forget like the api-key warmup above, so a slow/failed
  // sweep never gates worker startup or job processing.
  void sweepBookmarkBloomFiltersMissingTtl().catch((err: unknown) => {
    onError(err instanceof Error ? err : new Error(String(err)))
  })
  await Promise.all([
    warmUpEmbeddingBloomFilter(),
    warmUpUrlBlocklistBloomFilter(),
    warmUpEmailBlocklistBloomFilter(),
    warmUpEntityCacheBloomFilters(),
  ])
}
