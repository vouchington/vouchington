import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { makeReport } from '@/test-helpers/admin-reports'
import type { AdminModerationReport } from '../reports-client-types'

vi.mock(
  import('@/components/shared/time-ago'),
  () =>
    ({
      TimeAgo: ({ date }: { date: string }) => <span>{date}</span>,
    }) as unknown as typeof import('@/components/shared/time-ago'),
)

vi.mock(import('@/components/moderation/user-mod-notes-cell'), () => ({
  UserModNotesControl: () => null,
}))

vi.mock(
  import('../report-row-warn-button'),
  () =>
    ({
      ReportRowWarnButton: () => <button type='button'>Warn</button>,
    }) as unknown as typeof import('../report-row-warn-button'),
)

import { ReportDetail } from '../report-cluster-detail'

function renderDetail(overrides: Partial<AdminModerationReport>) {
  return render(
    <ReportDetail
      report={makeReport(overrides)}
      disabled={false}
      rerunning={false}
      onRerun={vi.fn<() => void>()}
      onWarn={vi.fn<() => void>()}
    />,
  )
}

describe('ReportDetail reporter labels', () => {
  it('links a named active reporter', () => {
    renderDetail({
      reporter_username: 'alice',
      reporter_display_name: 'Alice',
      reporter_is_deleted: false,
    })
    expect(screen.getByRole('link', { name: 'Alice' })).toHaveAttribute('href', '/user/alice')
  })

  it('shows Unnamed user for an unnamed active reporter', () => {
    renderDetail({
      reporter_user_id: 'reporter-1',
      reporter_username: null,
      reporter_display_name: null,
      reporter_is_deleted: false,
    })
    expect(screen.getByText('Unnamed user')).toBeVisible()
    expect(screen.queryByText('Deleted user')).not.toBeInTheDocument()
  })

  it('shows Deleted user for a deleted reporter', () => {
    renderDetail({
      reporter_user_id: 'reporter-1',
      reporter_username: null,
      reporter_display_name: null,
      reporter_is_deleted: true,
    })
    expect(screen.getByText('Deleted user')).toBeVisible()
    expect(screen.queryByText('Unnamed user')).not.toBeInTheDocument()
  })
})
