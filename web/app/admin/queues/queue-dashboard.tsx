'use client'

import { use, type ReactNode } from 'react'
import { DashboardContext, useDashboard, useSections, type Counts } from './use-queue-sections'
import type { SectionResult } from './queues-model'
import { AiAgentsSection } from './ai-agents-section'
import { QueueDomainsSection } from './queue-domains-section'
import { ScheduledJobsHeader } from './scheduled-jobs-header'
import { QueueActivity } from './queue-activity'

export function QueueDashboard({ children }: { children: ReactNode }) {
  const sections = useDashboard()
  const { counts, jobs, backfills } = sections
  function refresh() {
    void counts.refresh()
    void jobs.refresh()
    void backfills.refresh()
  }
  return (
    <DashboardContext value={sections}>
      <div>
        <ScheduledJobsHeader
          loading={counts.loading || jobs.loading || backfills.loading}
          onRefresh={refresh}
        />
        {children}
        <AiAgentsSection />
        <QueueDomainsSection />
      </div>
    </DashboardContext>
  )
}

export function CountsSection({ initial }: { initial: Promise<SectionResult<Counts>> }) {
  const { counts } = useSections()
  const result = counts.result ?? use(initial)
  return (
    <QueueActivity
      queues={result.data?.queues ?? null}
      loadedAt={result.data ? result.loadedAt : ''}
      onCounts={queues => {
        counts.invalidate()
        counts.setResult({ data: { queues }, loadedAt: new Date().toISOString() })
      }}
    />
  )
}
