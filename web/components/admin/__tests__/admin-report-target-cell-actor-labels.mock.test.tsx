import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { makeReport } from '@/test-helpers/admin-reports'
import type { CommunityBanEvasionContext } from '@/types/api-responses'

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

import { AdminReportTargetCell } from '../admin-report-target-cell'

function renderCell(banEvasion: Partial<CommunityBanEvasionContext>) {
  return render(
    <table>
      <tbody>
        <tr>
          <AdminReportTargetCell
            canOpenAdmin={false}
            targetLabel='Target'
            targetLabelFor={label => label}
            report={makeReport({
              community_ban_evasion: {
                community_id: 'community-1',
                community_slug: 'test-community',
                source_user_id: 'source-1',
                source_username: 'banned-user',
                source_display_name: null,
                source_is_deleted: false,
                score: 0.9,
                flagged_at: '2026-05-31T00:00:00.000Z',
                ...banEvasion,
              },
            })}
          />
        </tr>
      </tbody>
    </table>,
  )
}

describe('AdminReportTargetCell ban-evasion source labels', () => {
  it('links a named active source account', () => {
    renderCell({
      source_username: 'banned-user',
      source_display_name: 'Banned Member',
      source_is_deleted: false,
    })
    expect(screen.getByRole('link', { name: 'Banned Member' })).toHaveAttribute(
      'href',
      '/user/banned-user',
    )
  })

  it('shows Unnamed user for an unnamed active source account', () => {
    renderCell({
      source_user_id: 'source-1',
      source_username: null,
      source_display_name: null,
      source_is_deleted: false,
    })
    expect(screen.getByText('Unnamed user')).toBeVisible()
    expect(screen.queryByText('Deleted user')).not.toBeInTheDocument()
  })

  it('shows Deleted user for a deleted source account', () => {
    renderCell({
      source_user_id: 'source-1',
      source_username: null,
      source_display_name: null,
      source_is_deleted: true,
    })
    expect(screen.getByText('Deleted user')).toBeVisible()
    expect(screen.queryByText('Unnamed user')).not.toBeInTheDocument()
  })

  it('keeps a missing source account hidden', () => {
    renderCell({
      source_user_id: '',
      source_username: null,
      source_display_name: null,
      source_is_deleted: null,
    })
    expect(screen.getByText('Hidden')).toBeVisible()
  })
})
