import {
  createBackfill,
  createScheduledJob,
  mockFetchBackfills,
  mockFetchQueueDomains,
  mockFetchQueues,
  mockFetchScheduledJobs,
  mockTriggerBackfill,
  mockTriggerScheduledJob,
} from '@/test-helpers/app/admin/queues/page.mock-support'

import QueuesPage from '../page'

import type { ScheduledJob } from '@/lib/api/client/mq'

import { act, fireEvent, render, screen } from '@testing-library/react'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function defer<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => {
    resolve = res
  })
  return { promise, resolve }
}

describe('QueuesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFetchBackfills.mockResolvedValue({ backfills: [] })
    mockFetchQueueDomains.mockResolvedValue({ domains: [] })
    mockFetchQueues.mockResolvedValue({ queues: [], total: 0 })
    mockFetchScheduledJobs.mockResolvedValue({ jobs: [createScheduledJob()] })
    mockTriggerBackfill.mockResolvedValue({ success: true })
    mockTriggerScheduledJob.mockResolvedValue({ success: true })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('renders both catalogs while initial counts are pending', async () => {
    const counts = defer<{ queues: []; total: number }>()
    mockFetchQueues.mockReturnValueOnce(counts.promise)
    mockFetchBackfills.mockResolvedValueOnce({ backfills: [createBackfill()] })
    await act(async () => {
      void QueuesPage().then(page => render(page))
    })
    expect(screen.getByText('Send scheduled email')).toBeVisible()
    expect(screen.getByText('Backfill OpenAI post moderation')).toBeVisible()
    expect(screen.queryByText('0 waiting')).toBeNull()
    await act(async () => counts.resolve({ queues: [], total: 0 }))
    expect(screen.getByText('0 waiting')).toBeVisible()
    // AI Agents also reads queues once for its pause controls.
    expect(mockFetchQueues).toHaveBeenCalledTimes(2)
    for (const read of [mockFetchBackfills, mockFetchScheduledJobs]) {
      expect(read).toHaveBeenCalledTimes(1)
    }
  })

  it('updates both catalogs while Refresh counts are pending', async () => {
    await act(async () => render(await QueuesPage()))
    await screen.findByText('0 waiting')
    const counts = defer<{ queues: []; total: number }>()
    mockFetchQueues.mockReturnValueOnce(counts.promise)
    mockFetchScheduledJobs.mockResolvedValueOnce({
      jobs: [{ ...createScheduledJob(), description: 'New job' }],
    })
    mockFetchBackfills.mockResolvedValueOnce({ backfills: [createBackfill()] })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    })
    expect(screen.getByText('New job')).toBeVisible()
    expect(screen.getByText('Backfill OpenAI post moderation')).toBeVisible()
    await act(async () => counts.resolve({ queues: [], total: 0 }))
    // AI Agents also reads queues once for its pause controls.
    expect(mockFetchQueues).toHaveBeenCalledTimes(3)
    for (const read of [mockFetchBackfills, mockFetchScheduledJobs]) {
      expect(read).toHaveBeenCalledTimes(2)
    }
  })

  it('keeps the initial snapshot idle and streams only while enabled and visible', async () => {
    const sources: Source[] = []
    class Source extends EventTarget {
      close = vi.fn<() => void>()
      readonly url: string
      constructor(url: string) {
        super()
        this.url = url
        sources.push(this)
      }
    }
    vi.stubGlobal('EventSource', Source)
    vi.useFakeTimers()
    const { unmount } = await act(async () => render(await QueuesPage()))
    await act(() => vi.advanceTimersByTimeAsync(95_000))
    expect(mockFetchScheduledJobs).toHaveBeenCalledTimes(1)
    expect(mockFetchBackfills).toHaveBeenCalledTimes(1)
    expect(mockFetchQueues).toHaveBeenCalledTimes(2)
    expect(sources).toHaveLength(0)
    const toggle = screen.getByRole('checkbox', { name: 'Live updates' })
    fireEvent.click(toggle)
    expect(sources[0]?.url).toBe('/api/v1/mq/stream')
    act(() => {
      sources[0]!.dispatchEvent(
        new MessageEvent('stats', {
          data: JSON.stringify({
            queues: [{ waiting: 7, active: 1, failed: 0, delayed: 0 }],
          }),
        }),
      )
    })
    expect(screen.getByText('7 waiting')).toBeInTheDocument()
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    expect(sources[0]?.close).toHaveBeenCalledOnce()
    hidden.mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    expect(sources).toHaveLength(2)
    fireEvent.click(toggle)
    expect(sources[1]?.close).toHaveBeenCalledOnce()
    fireEvent.click(toggle)
    unmount()
    expect(sources[2]?.close).toHaveBeenCalledOnce()
  })

  it('limits closed-stream retries and cancels pending retries on hide or disable', async () => {
    vi.useFakeTimers()
    const sources: Source[] = []
    class Source extends EventTarget {
      static CLOSED = 2
      readyState = Source.CLOSED
      onerror: (() => void) | null = null
      close = vi.fn<() => void>()
      constructor() {
        super()
        sources.push(this)
      }
    }
    vi.stubGlobal('EventSource', Source)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    await act(async () => render(await QueuesPage()))
    const toggle = screen.getByRole('checkbox', { name: 'Live updates' })
    fireEvent.click(toggle)
    for (const [i, delay] of [5000, 10000, 20000, 40000, 60000].entries()) {
      act(() => sources.at(-1)!.onerror?.())
      vi.advanceTimersByTime(delay - 1)
      expect(sources).toHaveLength(i + 1)
      vi.advanceTimersByTime(1)
      expect(sources).toHaveLength(i + 2)
    }
    act(() => sources.at(-1)!.onerror?.())
    vi.advanceTimersByTime(120000)
    expect(sources).toHaveLength(6)
    fireEvent.click(toggle)
    fireEvent.click(toggle)
    act(() => sources.at(-1)!.onerror?.())
    hidden.mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    vi.advanceTimersByTime(60000)
    expect(sources).toHaveLength(7)
    hidden.mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    act(() => sources.at(-1)!.onerror?.())
    fireEvent.click(toggle)
    vi.advanceTimersByTime(60000)
    expect(sources).toHaveLength(8)
  })

  it('keeps live counts received during a slow Refresh after Live is turned off', async () => {
    const stream = new EventTarget()
    vi.stubGlobal(
      'EventSource',
      class {
        addEventListener(type: string, listener: EventListener) {
          stream.addEventListener(type, listener)
        }
        close = vi.fn<() => void>()
      },
    )
    await act(async () => render(await QueuesPage()))
    const toggle = screen.getByRole('checkbox', { name: 'Live updates' })
    fireEvent.click(toggle)
    const jobs = defer<{ jobs: ScheduledJob[] }>()
    mockFetchScheduledJobs.mockReturnValueOnce(jobs.promise)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    act(() => {
      stream.dispatchEvent(
        new MessageEvent('stats', {
          data: JSON.stringify({
            queues: [{ waiting: 9, active: 1, failed: 0, delayed: 0 }],
          }),
        }),
      )
    })
    fireEvent.click(toggle)
    jobs.resolve({ jobs: [{ ...createScheduledJob(), description: 'Updated catalog' }] })
    expect(await screen.findByText('Updated catalog')).toBeVisible()
    expect(screen.getByText('9 waiting')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('0 waiting')).toBeVisible()
  })

  it('refreshes only finished sections while jobs are pending', async () => {
    await act(async () => render(await QueuesPage()))
    const jobs = defer<{ jobs: ScheduledJob[] }>()
    mockFetchScheduledJobs.mockReturnValueOnce(jobs.promise)
    const refresh = screen.getByRole('button', { name: 'Refresh' })
    await act(async () => {
      fireEvent.click(refresh)
      fireEvent.click(refresh)
    })
    expect(mockFetchScheduledJobs).toHaveBeenCalledTimes(2)
    expect(mockFetchBackfills).toHaveBeenCalledTimes(2)
    expect(mockFetchQueues).toHaveBeenCalledTimes(3)

    mockFetchBackfills.mockResolvedValueOnce({ backfills: [createBackfill()] })
    fireEvent.click(screen.getByRole('button', { name: 'Refreshing...' }))
    expect(await screen.findByText('Backfill OpenAI post moderation')).toBeVisible()
    expect(mockFetchScheduledJobs).toHaveBeenCalledTimes(2)
    expect(mockFetchBackfills).toHaveBeenCalledTimes(3)
    expect(mockFetchQueues).toHaveBeenCalledTimes(4)
    await act(async () =>
      jobs.resolve({ jobs: [{ ...createScheduledJob(), description: 'Current job' }] }),
    )
    expect(screen.getByText('Current job')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
  })

  it('applies a pending job refresh after triggering a job', async () => {
    await act(async () => render(await QueuesPage()))
    const jobs = defer<{ jobs: ScheduledJob[] }>()
    mockFetchScheduledJobs.mockReturnValueOnce(jobs.promise)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Trigger' })[0]!)
    fireEvent.click(screen.getAllByRole('button', { name: 'Trigger' }).at(-1)!)
    expect(mockTriggerScheduledJob).toHaveBeenCalledOnce()
    await act(async () =>
      jobs.resolve({ jobs: [{ ...createScheduledJob(), description: 'Updated job' }] }),
    )
    expect(screen.getByText('Updated job')).toBeVisible()
    expect(mockFetchScheduledJobs).toHaveBeenCalledTimes(2)
  })

  it('applies a pending backfill refresh after triggering a backfill', async () => {
    mockFetchBackfills.mockResolvedValueOnce({ backfills: [createBackfill()] })
    await act(async () => render(await QueuesPage()))
    const pending = defer<{ backfills: [] }>()
    mockFetchBackfills.mockReturnValueOnce(pending.promise)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Run Backfill' })[0]!)
    fireEvent.click(screen.getAllByRole('button', { name: 'Run Backfill' }).at(-1)!)
    expect(mockTriggerBackfill).toHaveBeenCalledOnce()
    await act(async () => pending.resolve({ backfills: [] }))
    expect(screen.queryByText('Backfill OpenAI post moderation')).toBeNull()
    expect(mockFetchBackfills).toHaveBeenCalledTimes(2)
  })
})
