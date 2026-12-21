'use client'

import { createContext, use, useRef, useState } from 'react'
import { fetchQueues, fetchBackfills, fetchScheduledJobs } from '@/lib/api/client/mq'
import { type SectionResult, readSection, type QueueCounts } from './queues-model'

function useSection<T>(fetchData: () => Promise<T>) {
  const [result, setResult] = useState<SectionResult<T>>()
  const [loading, setLoading] = useState(false)
  const revision = useRef(0)

  function invalidate() {
    revision.current++
    setLoading(false)
  }

  async function refresh() {
    const current = ++revision.current
    setLoading(true)
    const next = await readSection(fetchData())
    if (current === revision.current) {
      setResult(next)
      setLoading(false)
    }
  }

  return { result, loading, refresh, invalidate, setResult }
}

export type Counts = { queues: QueueCounts[] }

export function useDashboard() {
  const counts = useSection<Counts>(fetchQueues)
  const jobs = useSection(fetchScheduledJobs)
  const backfills = useSection(fetchBackfills)
  return { counts, jobs, backfills }
}

export const DashboardContext = createContext<ReturnType<typeof useDashboard> | null>(null)

export function useSections() {
  const sections = use(DashboardContext)
  if (!sections) throw new Error('Missing QueueDashboard')
  return sections
}
