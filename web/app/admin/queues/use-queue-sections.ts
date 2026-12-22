'use client'

import { createContext, use, useRef, useState } from 'react'
import { fetchQueues, fetchBackfills, fetchScheduledJobs } from '@/lib/api/client/mq'
import { type SectionResult, readSection, type QueueCounts } from './queues-model'

function useSection<T>(fetchData: () => Promise<T>) {
  const [result, setResult] = useState<SectionResult<T>>()
  const [loading, setLoading] = useState(false)
  const pending = useRef(false)
  const liveRevision = useRef(0)

  function applyLive(data: T) {
    liveRevision.current++
    setResult({ data, loadedAt: new Date().toISOString() })
  }

  async function refresh() {
    if (pending.current) return
    pending.current = true
    setLoading(true)
    const revision = liveRevision.current
    try {
      const next = await readSection(fetchData())
      if (revision === liveRevision.current) setResult(next)
    } finally {
      pending.current = false
      setLoading(false)
    }
  }

  return { result, loading, refresh, applyLive }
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
