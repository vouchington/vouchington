import { ReportDetail } from '../report-cluster-detail'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AdminModerationReport } from '../reports-client-types'

vi.mock(
  import('@/components/shared/time-ago'),
  () =>
    ({
      TimeAgo: ({ date }: { date: string }) => <time data-testid='time-ago'>{date}</time>,
    }) as unknown as typeof import('@/components/shared/time-ago'),
)

vi.mock(
  import('@/components/ui/popover'),
  () =>
    ({
      Popover: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
      PopoverTrigger: ({ children }: { children: React.ReactNode }) => (
        <button type='button'>{children}</button>
      ),
      PopoverContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    }) as unknown as typeof import('@/components/ui/popover'),
)

vi.mock(import('@/components/moderation/user-mod-notes-cell'), () => ({
  UserModNotesControl: () => null,
  UserModNotesCell: () => (
    <td
      data-pw='user-mod-notes-cell'
      aria-label='mod notes'
    />
  ),
}))

vi.mock(
  import('../report-row-warn-button'),
  () =>
    ({
      ReportRowWarnButton: () => <button type='button'>Warn</button>,
    }) as unknown as typeof import('../report-row-warn-button'),
)

vi.mock(import('@/lib/api/client/community-ban-evasion'), () => ({
  confirmCommunityBanEvasion: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  dismissCommunityBanEvasion: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}))

vi.mock(
  import('@/lib/on-error'),
  () =>
    ({
      default: vi.fn<(err: unknown, options: { fallback: string }) => void>(),
    }) as unknown as typeof import('@/lib/on-error'),
)

import { AdminReportRow } from '../admin-report-row'

const report: AdminModerationReport = {
  id: 'report-1',
  case_id: 'case-1',
  created_at: '2026-05-31T00:00:00.000Z',
  reviewed_at: null,
  reporter_username: 'reporter',
  reporter_display_name: null,
  reporter_is_deleted: false,
  reporter_user_id: 'reporter-id',
  entity_type: 'post',
  entity_id: 'post-1',
  admin_action_path: null,
  target_content: null,
  target_label: 'Test post',
  target_path: '/posts/test-post',
  target_user_id: null,
  target_available: true,
  target_is_restricted: false,
  reason: 'spam',
  note: null,
  status: 'pending',
  report_count: 1,
  resolved_by_id: null,
  resolver_username: null,
  resolver_display_name: null,
  resolver_is_deleted: null,
  is_system_generated: false,
  automatic_judgement_enabled: true,
  judgement: {
    id: '00000000-0000-7000-8000-000000000001',
    recommended_action: 'warn',
    public_response: 'Public.',
    internal_response: 'Internal.',
    is_stale: true,
    judged_report_count: 1,
    judged_report_count_capped: false,
    current_report_count: 2,
    current_report_count_capped: false,
  },
  post_moderation_context: null,
}

describe('AdminReportRow judgement', () => {
  it('hides ordinary actions for a system-generated report with missing context', () => {
    render(
      <table>
        <tbody>
          <AdminReportRow
            active={false}
            disabled={false}
            canOpenAdmin
            onActiveChange={vi.fn<VitestLooseMock>()}
            onResolve={vi.fn<VitestLooseMock>()}
            onRerun={vi.fn<VitestLooseMock>()}
            onSelectionToggle={vi.fn<VitestLooseMock>()}
            report={{ ...report, is_system_generated: true, community_ban_evasion: null }}
            selected={false}
          />
        </tbody>
      </table>,
    )

    expect(screen.queryByRole('button', { name: /reviewed/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^dismiss /i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /issue warning/i })).not.toBeInTheDocument()
  })

  it('renders the stale judgement badge as phrasing content', () => {
    const { container } = render(
      <table>
        <tbody>
          <AdminReportRow
            active={false}
            disabled={false}
            canOpenAdmin
            onActiveChange={vi.fn<VitestLooseMock>()}
            onResolve={vi.fn<VitestLooseMock>()}
            onRerun={vi.fn<VitestLooseMock>()}
            onSelectionToggle={vi.fn<VitestLooseMock>()}
            report={report}
            selected={false}
          />
        </tbody>
      </table>,
    )

    const staleBadge = screen.getByText('Outdated')
    expect(staleBadge.tagName).toBe('SPAN')
    expect(container.querySelector('button div')).toBeNull()
  })
})

describe('Vouch note availability', () => {
  it.each([true, false])(
    'checks the current note on row and detail when removable is %s',
    removable => {
      const item = {
        ...report,
        reported_note: 'Snapshot',
        url_vouch_note_id: 'note',
        can_remove_vouch_note: removable,
      }
      const noop = vi.fn<VitestLooseMock>()
      render(
        <>
          <table>
            <tbody>
              <AdminReportRow
                active={false}
                disabled={false}
                canOpenAdmin
                onActiveChange={noop}
                onResolve={noop}
                onRerun={noop}
                onSelectionToggle={noop}
                report={item}
                selected={false}
              />
            </tbody>
          </table>
          <ReportDetail
            report={item}
            disabled={false}
            rerunning={false}
            onRerun={noop}
            onWarn={noop}
          />
        </>,
      )
      expect(screen.queryAllByText('Remove note')).toHaveLength(removable ? 2 : 0)
      expect(screen.getAllByText('Snapshot')).toHaveLength(2)
    },
  )
})
