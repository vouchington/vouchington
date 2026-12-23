import { Suspense } from 'react'
import { SequentialBoundaries } from '@/components/sequential-boundaries'
import { Spinner } from '@/components/ui/spinner'
import { requireAdmin } from '@/lib/auth/require-admin'
import { serverApi } from '@/lib/api/server'
import type { Backfill, QueueStats, ScheduledJob } from '@/lib/api/client/mq'
import { QueueDashboard, CountsSection } from './queue-dashboard'
import { JobsSection, BackfillsSection } from './catalog-sections'
import { readSection } from './queues-model'

export const dynamic = 'force-dynamic'

export default async function QueuesPage() {
  await requireAdmin()
  // A new server render supersedes any client refresh results from a previous visit.
  const visit = crypto.randomUUID()
  const counts = readSection(serverApi.get<{ queues: QueueStats[] }>('/api/v1/mq/queues'))
  const jobs = readSection(serverApi.get<{ jobs: ScheduledJob[] }>('/api/v1/mq/scheduled-jobs'))
  const backfills = readSection(serverApi.get<{ backfills: Backfill[] }>('/api/v1/mq/backfills'))
  return (
    <QueueDashboard key={visit}>
      <SequentialBoundaries>
        <Suspense fallback={<Spinner />}>
          <CountsSection initial={counts} />
        </Suspense>
        <Suspense fallback={<Spinner />}>
          <JobsSection initial={jobs} />
        </Suspense>
        <Suspense fallback={<Spinner />}>
          <BackfillsSection initial={backfills} />
        </Suspense>
      </SequentialBoundaries>
    </QueueDashboard>
  )
}
