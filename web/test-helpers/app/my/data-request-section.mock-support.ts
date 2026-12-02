import { createElement } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { expect, vi } from 'vitest'

import { DataRequestSection } from '@/app/(my)/my/data/data-request-section'

const { mockOnError, mockOnSuccess, mockRouterRefresh } = vi.hoisted(() => ({
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
  mockRouterRefresh: vi.fn<() => void>(),
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: mockOnSuccess,
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({
        refresh: mockRouterRefresh,
      }),
    }) as unknown as typeof import('next/navigation'),
)

function createJsonResponse(status: number, data: unknown): Response {
  return Response.json(data, { status })
}

/** A ready export's expiry, relative to the run so the component never sees it as expired. */
function createFutureExpiresAt(): string {
  return new Date(Date.now() + 30 * 86_400_000).toISOString()
}

type EventSourceListener = (event: MessageEvent) => void

class MockEventSource {
  static instances: MockEventSource[] = []
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  readonly url: string
  readonly listeners = new Map<string, Set<EventSourceListener>>()
  closed = false
  readyState = MockEventSource.CONNECTING

  constructor(url: string) {
    this.url = url
    MockEventSource.instances.push(this)
  }

  addEventListener(type: string, fn: EventSourceListener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)!.add(fn)
  }

  removeEventListener(type: string, fn: EventSourceListener) {
    this.listeners.get(type)?.delete(fn)
  }

  close() {
    this.closed = true
    this.readyState = MockEventSource.CLOSED
  }

  emit(type: string, data: unknown) {
    if (type === 'status') this.readyState = MockEventSource.OPEN
    const event = new MessageEvent(type, { data: JSON.stringify(data) })
    this.listeners.get(type)?.forEach(fn => fn(event))
  }

  emitConnectionError(state: 'connecting' | 'closed' = 'connecting') {
    this.readyState = state === 'closed' ? MockEventSource.CLOSED : MockEventSource.CONNECTING
    const event = new MessageEvent('error', { data: undefined })
    this.listeners.get('error')?.forEach(fn => fn(event))
  }

  emitOpen() {
    this.readyState = MockEventSource.OPEN
    this.listeners.get('open')?.forEach(fn => fn(new MessageEvent('open')))
  }
}

const originalEventSource = globalThis.EventSource

function installDataRequestDoubles() {
  MockEventSource.instances = []
  Object.defineProperty(globalThis, 'EventSource', {
    configurable: true,
    value: MockEventSource,
    writable: true,
  })
}

async function renderReadyWithoutDownloadLink(input: {
  refreshExpiresAt: string | null
  requestId: string
  userId: string
}) {
  const fetchMock = vi.fn<VitestLooseMock>()
  vi.stubGlobal('fetch', fetchMock)
  const createdAt = '2026-01-01T00:00:00.000Z'
  fetchMock.mockResolvedValueOnce(
    createJsonResponse(200, {
      id: input.requestId,
      status: 'ready',
      created_at: createdAt,
      expires_at: input.refreshExpiresAt,
      download_url: null,
    }),
  )
  fetchMock.mockResolvedValueOnce(
    createJsonResponse(200, {
      id: input.requestId,
      status: 'ready',
      created_at: createdAt,
      expires_at: createFutureExpiresAt(),
      download_url: 'https://s3.example.com/export.zip',
    }),
  )

  render(
    createElement(DataRequestSection, {
      userId: input.userId,
      initialRequest: {
        id: input.requestId,
        status: 'pending',
        created_at: createdAt,
        expires_at: null,
        download_url: null,
      },
    }),
  )
  await screen.findByText('Your export is being prepared. This may take a few minutes.')
  await waitFor(() => expect(MockEventSource.instances[0]).toBeDefined())
  vi.useFakeTimers()
  return MockEventSource.instances[0]!
}

function resetDataRequestDoubles() {
  Object.defineProperty(globalThis, 'EventSource', {
    configurable: true,
    value: originalEventSource,
    writable: true,
  })
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.useRealTimers()
}

export {
  createFutureExpiresAt,
  createJsonResponse,
  installDataRequestDoubles,
  MockEventSource,
  mockOnError,
  mockOnSuccess,
  mockRouterRefresh,
  renderReadyWithoutDownloadLink,
  resetDataRequestDoubles,
}
