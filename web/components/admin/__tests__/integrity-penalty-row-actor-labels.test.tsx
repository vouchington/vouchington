import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { IntegrityPenaltyRow } from '../integrity-penalty-row'
import type { IntegrityPenaltyRecord, IntegrityPenaltiesState } from '../use-integrity-penalties'

function makeState(): IntegrityPenaltiesState<IntegrityPenaltyRecord> {
  return {
    actionErrors: {},
    actionLoading: {},
    confirming: {},
    reconciliationRequired: {},
    reconcile: vi.fn<VitestLooseMock>(),
    revokeWithConfirmation: vi.fn<VitestLooseMock>(),
  } as unknown as IntegrityPenaltiesState<IntegrityPenaltyRecord>
}

function makePenalty(overrides: Partial<IntegrityPenaltyRecord> = {}): IntegrityPenaltyRecord {
  return {
    id: 'penalty-1',
    user_id: 'target-1',
    user_username: 'target-user',
    user_display_name: 'Target Name',
    user_is_deleted: false,
    creator_username: 'creator-user',
    creator_display_name: 'Creator Name',
    creator_is_deleted: false,
    revoker_username: 'revoker-user',
    revoker_display_name: 'Revoker Name',
    revoker_is_deleted: false,
    source_flag_type: 'mass_report_suspected',
    reason: 'mass_report_campaign',
    source_flag_id: 'flag-1',
    created_by_id: 'creator-1',
    revoked_at: '2026-06-02T12:00:00.000Z',
    revoked_by_id: 'revoker-1',
    created_at: '2026-06-01T12:00:00.000Z',
    ...overrides,
  }
}

function renderRow(penalty: IntegrityPenaltyRecord, state = makeState()) {
  return render(
    <table>
      <tbody>
        <IntegrityPenaltyRow
          initialStatus='all'
          penalty={penalty}
          runAction={async (_id, _action, fn) => {
            await fn()
          }}
          state={state}
        />
      </tbody>
    </table>,
  )
}

describe('IntegrityPenaltyRow actor labels', () => {
  it('renders named target, creator, and revoker links', () => {
    renderRow(makePenalty())
    expect(screen.getByRole('link', { name: 'Target Name' })).toHaveAttribute(
      'href',
      '/user/target-user',
    )
    expect(screen.getByRole('link', { name: 'by Creator Name' })).toHaveAttribute(
      'href',
      '/user/creator-user',
    )
    expect(screen.getByRole('link', { name: 'by Revoker Name' })).toHaveAttribute(
      'href',
      '/user/revoker-user',
    )
  })

  it('announces a failed action', () => {
    renderRow(makePenalty(), { ...makeState(), actionErrors: { 'penalty-1': 'Revoke failed.' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Revoke failed.')
  })

  it('renders Unnamed user for unnamed active target, creator, and revoker', () => {
    renderRow(
      makePenalty({
        user_username: null,
        user_display_name: null,
        user_is_deleted: false,
        creator_username: null,
        creator_display_name: null,
        creator_is_deleted: false,
        revoker_username: null,
        revoker_display_name: null,
        revoker_is_deleted: false,
      }),
    )
    expect(screen.getAllByText('Unnamed user')).toHaveLength(3)
    expect(screen.queryByText('Deleted user')).not.toBeInTheDocument()
  })

  it('renders Deleted user for soft-deleted target, creator, and revoker', () => {
    renderRow(
      makePenalty({
        user_username: null,
        user_display_name: null,
        user_is_deleted: true,
        creator_username: null,
        creator_display_name: null,
        creator_is_deleted: true,
        revoker_username: null,
        revoker_display_name: null,
        revoker_is_deleted: true,
      }),
    )
    expect(screen.getAllByText('Deleted user')).toHaveLength(3)
    expect(screen.queryByText('Unnamed user')).not.toBeInTheDocument()
  })
})
