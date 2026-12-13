export const createCrawlChunkEntityId = (crawlId: string, orderIndex: number): string =>
  `${crawlId}-${orderIndex}`
