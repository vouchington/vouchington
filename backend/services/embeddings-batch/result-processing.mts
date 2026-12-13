import { applyCrawlChunkBatchUpdates } from './entities/crawl-chunks.mts'
import { finalizeChunksIfCompleteForMany } from '@services/crawl-chunks/cleanup'

export async function processCrawlChunkBatchResults(filePath: string): Promise<void> {
  const crawlIds = await applyCrawlChunkBatchUpdates(filePath)
  await finalizeChunksIfCompleteForMany(crawlIds)
}
