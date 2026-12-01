import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { makeCluster } from '@/test-helpers/components/reports-client-clustered-fixtures'
import { ReportClusterStaffPostActions } from '../report-cluster-staff-post-actions'

const { mockPost, mockRefresh, mockOnError, mockOnSuccess } = vi.hoisted(() => ({
  mockPost: vi.fn<VitestLooseMock>(),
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

vi.mock(
  import('@/lib/api/client/instance'),
  () =>
    ({ clientApi: { post: mockPost } }) as unknown as typeof import('@/lib/api/client/instance'),
)

vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: mockOnSuccess,
}))

describe('ReportClusterStaffPostActions', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('removes the reported post with the report id after confirmation', async () => {
    mockPost.mockResolvedValueOnce({ clearance_status: 'rejected' })
    const cluster = makeCluster()
    render(
      <ReportClusterStaffPostActions
        disabled={false}
        cluster={cluster}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove post' }))
    expect(mockPost).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove post' }))

    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1))
    expect(mockPost).toHaveBeenCalledWith('/api/v1/posts/post-1/clearances', {
      status: 'rejected',
      reason_code: 'staff_rejected',
      report_id: cluster.reports[0]!.id,
    })
    expect(mockOnSuccess).toHaveBeenCalledWith('Post removed')
  })

  it('restores the reported post and reports a failure through onError', async () => {
    const failure = new Error('nope')
    mockPost.mockRejectedValueOnce(failure)
    render(
      <ReportClusterStaffPostActions
        disabled={false}
        cluster={makeCluster()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Restore post' }))
    fireEvent.click(screen.getByRole('button', { name: 'Restore post' }))

    await waitFor(() => expect(mockOnError).toHaveBeenCalledTimes(1))
    expect(mockPost).toHaveBeenCalledWith(
      '/api/v1/posts/post-1/clearances',
      expect.objectContaining({ status: 'approved', reason_code: 'staff_approved' }),
    )
    expect(mockOnError).toHaveBeenCalledWith(failure, {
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
