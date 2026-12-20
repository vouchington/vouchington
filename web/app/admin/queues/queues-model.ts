import type { Backfill, QueueStats, ScheduledJob } from '@/lib/api/client/mq'

export interface QueueSnapshot {
  queues: QueueStats[] | null
  loadedAt: string
  jobs: ScheduledJob[]
  backfills: Backfill[]
}

export interface QueuesPageState extends QueueSnapshot {
  loading: boolean
  error: string | null
  actionLoading: Record<string, boolean>
  pendingJob: ScheduledJob | null
  pendingBackfill: Backfill | null
}

export type QueuesPageAction =
  | Partial<QueuesPageState>
  | ((state: QueuesPageState) => Partial<QueuesPageState>)

export function queuesPageReducer(
  state: QueuesPageState,
  action: QueuesPageAction,
): QueuesPageState {
  return { ...state, ...(typeof action === 'function' ? action(state) : action) }
}
