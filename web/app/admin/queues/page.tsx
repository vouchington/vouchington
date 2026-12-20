import { serverApi } from '@/lib/api/server'
import type { Backfill, QueueStats, ScheduledJob } from '@/lib/api/client/mq'
import { QueueDashboard } from './queue-dashboard'
import { ScheduledJobsErrorState } from './scheduled-jobs-load-state'

export const dynamic = 'force-dynamic'

export default async function QueuesPage() {
  const [jobsResult, backfillsResult, queueResult] = await Promise.all([
    serverApi.get<{ jobs: ScheduledJob[] }>('/api/v1/mq/scheduled-jobs').catch((err: unknown) => ({
      error: err instanceof Error ? err.message : 'Failed to load scheduled jobs',
    })),
    serverApi.get<{ backfills: Backfill[] }>('/api/v1/mq/backfills').catch(() => null),
    serverApi.get<{ queues: QueueStats[] }>('/api/v1/mq/queues').catch(() => null),
  ])
  if ('error' in jobsResult) return <ScheduledJobsErrorState error={jobsResult.error} />
  const loadedAt = new Date().toISOString()
  return (
    <QueueDashboard
      key={loadedAt}
      initial={{
        jobs: jobsResult.jobs,
        backfills: backfillsResult?.backfills ?? [],
        queues: queueResult?.queues ?? null,
        loadedAt,
      }}
    />
  )
}
