import {
  createFutureExpiresAt,
  createJsonResponse,
  installDataRequestDoubles,
  MockEventSource,
  resetDataRequestDoubles,
} from '@/test-helpers/app/my/data-request-section.mock-support'

import { act, render, screen, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DataRequestSection } from '../data-request-section'

describe('DataRequestSection', () => {
  beforeEach(() => {
    installDataRequestDoubles()
  })

  afterEach(() => {
    resetDataRequestDoubles()
  })
  it('renders the request button without fetching on mount when initialRequest is null', () => {
    const fetchMock = vi.fn<VitestLooseMock>()
    vi.stubGlobal('fetch', fetchMock)

    render(
      <DataRequestSection
        userId='user-no-export'
        initialRequest={null}
      />,
    )

    expect(screen.getByRole('button', { name: 'Request Data Export' })).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows the load error without fetching on mount when initialLoadError is true', () => {
    const fetchMock = vi.fn<VitestLooseMock>()
    vi.stubGlobal('fetch', fetchMock)

    render(
      <DataRequestSection
        userId='user-load-error'
        initialRequest={null}
        initialLoadError
      />,
    )

    expect(screen.getByText('Failed to load export status. Please refresh.')).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('renders the export section as a level-two heading under the settings title', () => {
    render(
      <DataRequestSection
        userId='user-heading'
        initialRequest={null}
      />,
    )

    expect(screen.getByRole('heading', { level: 2, name: 'Data Export' })).toBeVisible()
  })

  it('clears stale failed error when switching to an account with a ready export', async () => {
    const { rerender } = render(
      <DataRequestSection
        userId='user-1'
        initialRequest={{
          id: 'request-failed',
          status: 'failed',
          created_at: '2026-01-01T00:00:00.000Z',
          expires_at: null,
          download_url: null,
        }}
      />,
    )

    expect(screen.getByText('Your data export failed. Please try again.')).toBeInTheDocument()

    rerender(
      <DataRequestSection
        userId='user-2'
        initialRequest={{
          id: 'request-ready',
          status: 'ready',
          created_at: '2026-01-02T00:00:00.000Z',
          expires_at: createFutureExpiresAt(),
          download_url: 'https://s3.example.com/export.zip?X-Amz-Signature=abc',
        }}
      />,
    )

    await screen.findByRole('link', { name: 'Download export' })
    expect(screen.queryByText('Your data export failed. Please try again.')).toBeNull()
  })

  it('opens an SSE stream when request is pending and closes it on unmount', async () => {
    const fetchMock = vi.fn<VitestLooseMock>()
    vi.stubGlobal('fetch', fetchMock)

    // Fetch triggered by the SSE status event resolves to completed.
    fetchMock.mockResolvedValueOnce(
      createJsonResponse(200, {
        id: 'request-pending',
        status: 'ready',
        created_at: '2026-01-01T00:00:00.000Z',
        expires_at: createFutureExpiresAt(),
        download_url: 'https://s3.example.com/export.zip',
      }),
    )

    const { unmount } = render(
      <DataRequestSection
        userId='user-sse-pending'
        initialRequest={{
          id: 'request-pending',
          status: 'pending',
          created_at: '2026-01-01T00:00:00.000Z',
          expires_at: null,
          download_url: null,
        }}
      />,
    )

    expect(
      screen.getByText('Your export is being prepared. This may take a few minutes.'),
    ).toBeInTheDocument()
    await waitFor(() => expect(MockEventSource.instances[0]).toBeDefined())

    const es = MockEventSource.instances[0]!
    expect(es).toBeDefined()
    expect(es.url).toContain('request_id=request-pending')
    expect(es.closed).toBe(false)

    // Emit a status event; the hook fetches fresh data and updates UI.
    await act(async () => {
      es.emit('status', { status: 'ready', download_url: 'https://s3.example.com/export.zip' })
    })

    await screen.findByRole('link', { name: 'Download export' })

    unmount()
    expect(es.closed).toBe(true)
  })

  it('retries fetching a download link when SSE reports ready without a URL', async () => {
    const fetchMock = vi.fn<VitestLooseMock>()
    vi.stubGlobal('fetch', fetchMock)

    // REST refresh after SSE status event fails
    fetchMock.mockRejectedValueOnce(new Error('network error'))
    fetchMock.mockResolvedValueOnce(
      createJsonResponse(200, {
        id: 'request-pending-rest-fail',
        status: 'ready',
        created_at: '2026-01-01T00:00:00.000Z',
        expires_at: createFutureExpiresAt(),
        download_url: 'https://s3.example.com/export.zip',
      }),
    )

    render(
      <DataRequestSection
        userId='user-sse-rest-fail'
        initialRequest={{
          id: 'request-pending-rest-fail',
          status: 'pending',
          created_at: '2026-01-01T00:00:00.000Z',
          expires_at: null,
          download_url: null,
        }}
      />,
    )

    expect(
      screen.getByText('Your export is being prepared. This may take a few minutes.'),
    ).toBeInTheDocument()
    await waitFor(() => expect(MockEventSource.instances[0]).toBeDefined())
    vi.useFakeTimers()

    const es = MockEventSource.instances[0]!
    // Emit a ready event with no download_url in the SSE payload
    await act(async () => {
      es.emit('status', { status: 'ready' })
    })

    expect(
      screen.getByText('Your export is being prepared. This may take a few minutes.'),
    ).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })

    expect(screen.getByRole('link', { name: 'Download export' })).toBeInTheDocument()
  })
})
