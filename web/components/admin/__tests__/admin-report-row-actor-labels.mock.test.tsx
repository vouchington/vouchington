import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { makeReport } from '@/test-helpers/admin-reports'
import type { AdminModerationReport } from '../reports-client-types'

vi.mock(
  import('@/components/shared/time-ago'),
  () =>
    ({
      TimeAgo: ({ date }: { date: string }) => <time>{date}</time>,
    }) as unknown as typeof import('@/components/shared/time-ago'),
)

vi.mock(import('@/components/moderation/user-mod-notes-cell'), () => ({
  UserModNotesCell: () => <td aria-label='mod notes' />,
}))

vi.mock(
  import('../report-row-warn-button'),
  () =>
    ({
      ReportRowWarnButton: () => <button type='button'>Warn</button>,
    }) as unknown as typeof import('../report-row-warn-button'),
)

import { AdminReportRow } from '../admin-report-row'

function renderRow(overrides: Partial<AdminModerationReport>) {
  return render(
    <table>
      <tbody>
        <AdminReportRow
          active={false}
          disabled={false}
          onActiveChange={vi.fn<VitestLooseMock>()}
          onResolve={vi.fn<VitestLooseMock>()}
          onRerun={vi.fn<VitestLooseMock>()}
          onSelectionToggle={vi.fn<VitestLooseMock>()}
          report={makeReport(overrides)}
          selected={false}
        />
      </tbody>
    </table>,
  )
}

describe('AdminReportRow actor labels', () => {
  it('shows named reporter and resolver links or text', () => {
    renderRow({
      reporter_username: 'alice',
      reporter_display_name: 'Alice',
      reporter_is_deleted: false,
      resolved_by_id: 'resolver-1',
      resolver_username: 'bob',
      resolver_display_name: 'Bob',
      resolver_is_deleted: false,
    })
    expect(screen.getByRole('link', { name: 'Alice' })).toHaveAttribute('href', '/user/alice')
    expect(screen.getByText('Bob')).toBeVisible()
  })

  it('shows Unnamed user for unnamed active reporter and resolver', () => {
    renderRow({
      reporter_user_id: 'reporter-1',
      reporter_username: null,
      reporter_display_name: null,
      reporter_is_deleted: false,
      resolved_by_id: 'resolver-1',
      resolver_username: null,
      resolver_display_name: null,
      resolver_is_deleted: false,
    })
    expect(screen.getAllByText('Unnamed user')).toHaveLength(2)
    expect(screen.queryByText('Deleted user')).not.toBeInTheDocument()
  })

  it('shows Deleted user for deleted reporter and resolver', () => {
    renderRow({
      reporter_user_id: 'reporter-1',
      reporter_username: null,
      reporter_display_name: null,
      reporter_is_deleted: true,
      resolved_by_id: 'resolver-1',
      resolver_username: null,
      resolver_display_name: null,
      resolver_is_deleted: true,
    })
    expect(screen.getAllByText('Deleted user')).toHaveLength(2)
    expect(screen.queryByText('Unnamed user')).not.toBeInTheDocument()
  })
})
