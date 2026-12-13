'use client'

import { clientApi } from './instance'
import { parseHackerNewsConfig, type HackerNewsConfig } from '@/lib/hacker-news-config'

export async function getHackerNewsConfigClient(signal?: AbortSignal): Promise<HackerNewsConfig> {
  return parseHackerNewsConfig(
    await clientApi.get<HackerNewsConfig>('/api/v1/hacker-news-config', { signal }),
  )
}
