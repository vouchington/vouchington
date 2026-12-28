import {
  createJsonResponse,
  installDataRequestDoubles,
  MockEventSource,
  mockOnError,
  renderReadyWithoutDownloadLink,
  resetDataRequestDoubles,
} from '@/test-helpers/app/my/data-request-section.mock-support'

import { act, render, screen, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DataRequestSection } from '../data-request-section'

const { mockNow } = vi.hoisted(() => ({
  mockNow: vi.fn<() => number | null>(() => Date.parse('2026-01-01T00:00:00.000Z')),
}))

vi.mock(import('@/hooks/use-now'), () => ({ useNow: mockNow }))

describe('DataRequestSection', () => {
  beforeEach(() => {
    mockNow.mockReturnValue(Date.parse('2026-01-01T00:00:00.000Z'))
    installDataRequestDoubles()
  })

  afterEach(() => {
    resetDataRequestDoubles()
  })
  it('shows server message details when requesting an export fails', async () => {
    mockOnError.mockReturnValue('Export queue is paused')
    const fetchMock = vi.fn<VitestLooseMock>()
    vi.stubGlobal('fetch', fetchMock)

    fetchMock.mockResolvedValueOnce(
      createJsonResponse(500, {
        message: 'Export queue is paused',
      }),
    )

    render(
      <DataRequestSection
        userId='user-request-message-error'
        initialRequest={null}
      />,
    )

    screen.getByRole('button', { name: 'Request Data Export' }).click()

    expect(await screen.findByText('Export queue is paused')).toBeInTheDocument()
  })

  it('uses a neutral server snapshot before transitioning from valid to expired', () => {
    mockNow.mockReturnValue(null)
    const initialRequest = {
      id: 'request-expiry-transition',
      status: 'ready' as const,
      created_at: '2026-01-01T00:00:00.000Z',
      expires_at: '2026-01-02T00:00:00.000Z',
      download_url: 'https://s3.example.com/export.zip',
    }

    const { rerender } = render(
      <DataRequestSection
        userId='user-expiry-transition'
        initialRequest={initialRequest}
      />,
    )
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Download export' })).toBeNull()

    mockNow.mockReturnValue(Date.parse('2026-01-01T12:00:00.000Z'))
    rerender(
      <DataRequestSection
        userId='user-expiry-transition'
        initialRequest={initialRequest}
      />,
    )
    expect(screen.getByRole('link', { name: 'Download export' })).toBeInTheDocument()

    mockNow.mockReturnValue(Date.parse('2026-01-02T00:00:00.000Z'))
    rerender(
      <DataRequestSection
        userId='user-expiry-transition'
        initialRequest={initialRequest}
      />,
    )
    expect(screen.getByText(/Your previous export expired/)).toBeInTheDocument()
  })

  it('shows a refresh error and closes when the reconnect check itself fails non-retryably', async () => {
    const fetchMock = vi.fn<VitestLooseMock>()
    vi.stubGlobal('fetch', fetchMock)

    // Reconnect fetch triggered by the SSE error: a non-retryable client error (not 429/5xx).
    fetchMock.mockResolvedValueOnce(createJsonResponse(403, { error: 'Forbidden' }))

    render(
      <DataRequestSection
        userId='user-sse-refresh-forbidden'
        initialRequest={{
          id: 'request-refresh-forbidden',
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

    await act(async () => {
      es.emit('error', { error: 'Stream timed out' })
    })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to track export status. Please refresh.',
    )
    expect(es.closed).toBe(true)
  })

  it('keeps retrying when reconnect refresh returns ready without a download link', async () => {
    const es = await renderReadyWithoutDownloadLink({
      refreshExpiresAt: null,
      requestId: 'request-refresh-ready-no-url',
      userId: 'user-sse-refresh-ready-no-url',
    })

    await act(async () => {
      es.emit('error', { error: 'Stream timed out' })
    })

    expect(
      screen.getByText('Your export is being prepared. This may take a few minutes.'),
    ).toBeInTheDocument()
    expect(es.closed).toBe(false)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })

    expect(screen.getByRole('link', { name: 'Download export' })).toBeInTheDocument()
  })
})
