import { serverApi } from '@/lib/api/server'
import type { Backfill, QueueStats, ScheduledJob } from '@/lib/api/client/mq'
import { QueueDashboard } from './queue-dashboard'
import { loadQueueSnapshot } from './queues-model'

export const dynamic = 'force-dynamic'

export default async function QueuesPage() {
  const initial = await loadQueueSnapshot(
    serverApi.get<{ jobs: ScheduledJob[] }>('/api/v1/mq/scheduled-jobs'),
    serverApi.get<{ backfills: Backfill[] }>('/api/v1/mq/backfills'),
    serverApi.get<{ queues: QueueStats[] }>('/api/v1/mq/queues'),
    'Failed to load scheduled jobs',
  )
  return (
    <QueueDashboard
      key={initial.loadedAt}
      initial={initial}
    />
  )
}
