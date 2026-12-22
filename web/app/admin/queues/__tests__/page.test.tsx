import { ApiError } from '@vouchington/api-client'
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

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
    vi.useRealTimers()
  })

  it('keeps counts, backfills and Refresh available when scheduled jobs fail', async () => {
    mockFetchScheduledJobs.mockRejectedValueOnce(new ApiError('Queue API unavailable', 503))
    mockFetchBackfills.mockResolvedValue({ backfills: [createBackfill()] })
    await act(async () => render(await QueuesPage()))
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load scheduled jobs')
    expect(screen.getByText('0 waiting')).toBeVisible()
    expect(screen.getByText('Backfill OpenAI post moderation')).toBeVisible()
    expect(screen.queryByText('Send scheduled email')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('Send scheduled email')).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the controls available when the initial counts fail and recovers on refresh', async () => {
    mockFetchQueues.mockRejectedValueOnce(new Error('Stats unavailable'))
    mockFetchBackfills.mockResolvedValue({ backfills: [createBackfill()] })
    await act(async () => render(await QueuesPage()))
    expect(await screen.findByText('Queue counts unavailable')).toBeVisible()
    expect(screen.getAllByRole('button', { name: 'Trigger' })[0]).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Run Backfill' })[0]).toBeEnabled()
    expect(screen.getByRole('heading', { name: 'AI Agents' })).toBeVisible()
    expect(await screen.findByText('Background domains')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('0 waiting')).toBeVisible()
  })

  it('renders the shared inline error alert when refresh fails after jobs loaded', async () => {
    let rejectRefresh: (error: Error) => void = () => {}
    mockFetchScheduledJobs
      .mockResolvedValueOnce({ jobs: [createScheduledJob()] })
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectRefresh = reject
          }),
      )

    await act(async () => render(await QueuesPage()))

    expect(await screen.findByText('Scheduled Jobs')).toBeInTheDocument()

    await waitFor(() => {
      expect(mockFetchScheduledJobs).toHaveBeenCalledTimes(1)
    })

    mockFetchBackfills.mockResolvedValueOnce({ backfills: [createBackfill()] })
    mockFetchQueues.mockResolvedValueOnce({
      queues: [
        { name: 'mail', waiting: 5, active: 0, failed: 0, delayed: 0, completed: 0, paused: false },
      ],
      total: 1,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

    await waitFor(() => {
      expect(mockFetchScheduledJobs).toHaveBeenCalledTimes(2)
    })
    expect(screen.getByText('Refreshing...')).toBeInTheDocument()
    expect(screen.queryByText('Failed to load scheduled jobs')).not.toBeInTheDocument()

    rejectRefresh(new Error('Refresh failed'))

    expect(await screen.findByText('Failed to load scheduled jobs')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Error Loading Scheduled Jobs')
    expect(screen.getByText('5 waiting')).toBeVisible()
    expect(screen.getByText('Backfill OpenAI post moderation')).toBeVisible()
  })

  it('shows success toast when triggering a job succeeds', async () => {
    await act(async () => render(await QueuesPage()))

    expect(await screen.findByText('Scheduled Jobs')).toBeInTheDocument()

    // First click opens the dialog (row button); second click confirms it.
    const triggerButtons = screen.getAllByRole('button', { name: 'Trigger' })
    fireEvent.click(triggerButtons[0]!)
    const confirmButtons = screen.getAllByRole('button', { name: 'Trigger' })
    fireEvent.click(confirmButtons.at(-1)!)

    await waitFor(() => {
      expect(mockTriggerScheduledJob).toHaveBeenCalledWith('job-1')
      expect(toastMock.success).toHaveBeenCalledWith('Job Send scheduled email triggered')
    })
  })

  it('reports trigger failures via onError fallback', async () => {
    mockTriggerScheduledJob.mockRejectedValueOnce(new Error('Trigger failed'))

    await act(async () => render(await QueuesPage()))

    expect(await screen.findByText('Scheduled Jobs')).toBeInTheDocument()

    // First click opens the dialog (row button); second click confirms it.
    const triggerButtons = screen.getAllByRole('button', { name: 'Trigger' })
    fireEvent.click(triggerButtons[0]!)
    const confirmButtons = screen.getAllByRole('button', { name: 'Trigger' })
    fireEvent.click(confirmButtons.at(-1)!)

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to trigger Send scheduled email')
    })
  })

  it('shows the backfills table when backfills are returned', async () => {
    mockFetchBackfills.mockResolvedValue({ backfills: [createBackfill()] })

    await act(async () => render(await QueuesPage()))

    expect(await screen.findByText('Backfills')).toBeInTheDocument()
    expect(screen.getByText('Backfill OpenAI post moderation')).toBeInTheDocument()
  })

  it('hides the backfills section when fetchBackfills returns empty', async () => {
    await act(async () => render(await QueuesPage()))

    expect(await screen.findByText('Scheduled Jobs')).toBeInTheDocument()
    expect(screen.queryByText('Backfills')).not.toBeInTheDocument()
  })

  it('distinguishes unavailable backfills from an empty list and recovers on Refresh', async () => {
    mockFetchBackfills.mockRejectedValueOnce(new Error('Backfills unavailable'))
    await act(async () => render(await QueuesPage()))
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load backfills')
    expect(screen.getByRole('heading', { name: 'Backfills' })).toBeVisible()
    expect(screen.getByText('Send scheduled email')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(screen.queryByText('Backfills')).not.toBeInTheDocument()
  })
  it('shows success toast when triggering a backfill succeeds', async () => {
    mockFetchBackfills.mockResolvedValue({ backfills: [createBackfill()] })

    await act(async () => render(await QueuesPage()))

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

    await act(async () => render(await QueuesPage()))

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
