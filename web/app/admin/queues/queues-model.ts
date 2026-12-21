import type { Backfill, QueueStats, ScheduledJob } from '@/lib/api/client/mq'

export type QueueCounts = Pick<QueueStats, 'waiting' | 'active' | 'failed' | 'delayed'>

export interface QueueSnapshot {
  queues: QueueCounts[] | null
  loadedAt: string
  jobs: ScheduledJob[]
  backfills: Backfill[] | null
  backfillsError: string | null
  jobsError: string | null
}

export interface QueuesPageState extends QueueSnapshot {
  loading: boolean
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

function errorMessage(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback
}

export async function loadQueueSnapshot(
  jobsRequest: Promise<{ jobs: ScheduledJob[] }>,
  backfillsRequest: Promise<{ backfills: Backfill[] }>,
  queuesRequest: Promise<{ queues: QueueStats[] }>,
  jobsFallback: string,
): Promise<QueueSnapshot> {
  const [jobs, backfills, queues] = await Promise.allSettled([
    jobsRequest,
    backfillsRequest,
    queuesRequest,
  ])
  return {
    loadedAt: new Date().toISOString(),
    queues: queues.status === 'fulfilled' ? queues.value.queues : null,
    jobs: jobs.status === 'fulfilled' ? jobs.value.jobs : [],
    jobsError: jobs.status === 'rejected' ? errorMessage(jobs.reason, jobsFallback) : null,
    backfills: backfills.status === 'fulfilled' ? backfills.value.backfills : null,
    backfillsError:
      backfills.status === 'rejected'
        ? errorMessage(backfills.reason, 'Failed to load backfills')
        : null,
  }
}
