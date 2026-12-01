import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { makeCluster } from '@/test-helpers/components/reports-client-clustered-fixtures'
import { ReportClusterStaffPostActions } from '../report-cluster-staff-post-actions'

const { mockFetch, mockRefresh, mockOnError, mockOnSuccess } = vi.hoisted(() => ({
  mockFetch: vi.fn<VitestLooseMock>(),
  mockRefresh: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: mockRefresh }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: mockOnSuccess,
}))

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function postedRequest() {
  const [url, init] = mockFetch.mock.calls[0] as [unknown, RequestInit]
  return { url: String(url), body: JSON.parse(init.body as string) as unknown }
}

describe('ReportClusterStaffPostActions', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('removes the reported post with the report id after confirmation', async () => {
    mockFetch.mockResolvedValueOnce(json(200, { clearance_status: 'rejected' }))
    const cluster = makeCluster()
    render(
      <ReportClusterStaffPostActions
        disabled={false}
        cluster={cluster}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove post' }))
    expect(mockFetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove post' }))

    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1))
    const { url, body } = postedRequest()
    expect(url).toMatch(/\/api\/v1\/posts\/post-1\/clearances$/)
    expect(body).toEqual({
      status: 'rejected',
      reason_code: 'staff_rejected',
      report_id: cluster.reports[0]!.id,
    })
    expect(mockOnSuccess).toHaveBeenCalledWith('Post removed')
  })

  it('restores the reported post and reports a failure through onError', async () => {
    mockFetch.mockResolvedValueOnce(json(500, { error: 'nope' }))
    render(
      <ReportClusterStaffPostActions
        disabled={false}
        cluster={makeCluster()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Restore post' }))
    fireEvent.click(screen.getByRole('button', { name: 'Restore post' }))

    await waitFor(() => expect(mockOnError).toHaveBeenCalledTimes(1))
    expect(postedRequest().body).toMatchObject({
      status: 'approved',
      reason_code: 'staff_approved',
    })
    expect(mockOnError).toHaveBeenCalledWith(expect.anything(), {
      fallback: 'Could not restore the post',
    })
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('renders nothing for a non-post target', () => {
    const { container } = render(
      <ReportClusterStaffPostActions
        disabled={false}
        cluster={makeCluster({ entity_type: 'user', entity_id: 'user-9' })}
      />,
    )

    expect(container).toBeEmptyDOMElement()
  })
})
