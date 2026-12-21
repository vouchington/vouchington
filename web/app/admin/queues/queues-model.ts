import type { QueueStats } from '@/lib/api/client/mq'

export type QueueCounts = Pick<QueueStats, 'waiting' | 'active' | 'failed' | 'delayed'>

export type SectionResult<T> = { data: T; loadedAt: string } | { data: null; error: string }

export async function readSection<T>(request: Promise<T>): Promise<SectionResult<T>> {
  try {
    const data = await request
    return { data, loadedAt: new Date().toISOString() }
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : '' }
  }
}
