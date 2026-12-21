import {
  createBackfill,
  createScheduledJob,
  mockFetchBackfills,
  mockFetchQueueDomains,
  mockFetchQueues,
  mockFetchScheduledJobs,
  mockTriggerBackfill,
  mockTriggerScheduledJob,
  toastMock,
} from '@/test-helpers/app/admin/queues/page.mock-support'

import QueuesPage from '../page'

import type { ScheduledJob } from '@/lib/api/client/mq'

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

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
    const { unmount } = render(await QueuesPage())
    await act(() => vi.advanceTimersByTimeAsync(95_000))
    expect(mockFetchScheduledJobs).toHaveBeenCalledTimes(1)
    expect(mockFetchBackfills).toHaveBeenCalledTimes(1)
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
    render(await QueuesPage())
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
    render(await QueuesPage())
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

  it('serializes overlapping scheduled job refreshes', async () => {
    vi.useFakeTimers()
    render(await QueuesPage())

    await act(async () => {
      await Promise.resolve()
    })

    expect(screen.getByText('Scheduled Jobs')).toBeInTheDocument()
    expect(mockFetchScheduledJobs).toHaveBeenCalledTimes(1)
    vi.clearAllMocks()

    const scheduledJobs = defer<{ jobs: ScheduledJob[] }>()
    mockFetchScheduledJobs.mockReturnValueOnce(scheduledJobs.promise)
    mockFetchBackfills.mockResolvedValue({ backfills: [] })

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })

    expect(mockFetchScheduledJobs).toHaveBeenCalledTimes(1)

    await act(async () => {
      scheduledJobs.resolve({ jobs: [{ ...createScheduledJob(), description: 'Serialized job' }] })
      await scheduledJobs.promise
    })

    expect(screen.getByText('Serialized job')).toBeInTheDocument()
  })

  it('shows success toast when triggering a backfill succeeds', async () => {
    mockFetchBackfills.mockResolvedValue({ backfills: [createBackfill()] })

    render(await QueuesPage())

    expect(await screen.findByText('Backfills')).toBeInTheDocument()

    // First click opens the dialog; second click confirms.
    const runButtons = screen.getAllByRole('button', { name: 'Run Backfill' })
    fireEvent.click(runButtons[0]!)
    const confirmButtons = screen.getAllByRole('button', { name: 'Run Backfill' })
    fireEvent.click(confirmButtons.at(-1)!)

    await waitFor(() => {
      expect(mockTriggerBackfill).toHaveBeenCalledWith('backfill-1')
      expect(toastMock.success).toHaveBeenCalledWith(
        'Backfill "Backfill OpenAI post moderation" enqueued',
      )
    })
  })

  it('reports backfill trigger failures via onError fallback', async () => {
    mockFetchBackfills.mockResolvedValue({ backfills: [createBackfill()] })
    mockTriggerBackfill.mockRejectedValueOnce(new Error('Trigger failed'))

    render(await QueuesPage())

    expect(await screen.findByText('Backfills')).toBeInTheDocument()

    const runButtons = screen.getAllByRole('button', { name: 'Run Backfill' })
    fireEvent.click(runButtons[0]!)
    const confirmButtons = screen.getAllByRole('button', { name: 'Run Backfill' })
    fireEvent.click(confirmButtons.at(-1)!)

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith(
        'Failed to trigger backfill: Backfill OpenAI post moderation',
      )
    })
  })
})
