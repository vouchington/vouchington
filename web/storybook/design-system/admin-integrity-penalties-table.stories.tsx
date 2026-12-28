import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, fn, within } from 'storybook/test'
import { IntegrityPenaltiesTable } from '@/components/admin/integrity-penalties-table'
import type {
  IntegrityPenaltiesState,
  IntegrityPenaltyRecord,
} from '@/components/admin/use-integrity-penalties'

const meta = {
  title: 'Design System/Components/Admin Integrity Penalties Table',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const penalty: IntegrityPenaltyRecord = {
  id: 'penalty-001',
  user_id: 'user-sanora',
  user_username: 'recipient',
  user_display_name: null,
  user_is_deleted: false,
  creator_username: null,
  creator_display_name: null,
  creator_is_deleted: null,
  revoker_username: null,
  revoker_display_name: null,
  revoker_is_deleted: null,
  source_flag_type: null,
  reason: 'voting_ring',
  source_flag_id: 'report-flag-001',
  created_by_id: 'admin-morgan',
  revoked_at: null,
  revoked_by_id: null,
  created_at: '2026-06-05T17:40:00.000Z',
}

const confirmedRevokeState = {
  pages: [],
  hasNextPage: false,
  endCursor: null,
  loadMore: fn(async () => true),
  replaceFirstPage: fn(),
  refreshLoadedPages: fn(async () => {}),
  resetToFirstPage: fn(),
  loadingMore: false,
  fetchError: null,
  clearError: fn(),
  actionErrors: {},
  actionLoading: {},
  confirming: { [penalty.id]: true },
  handleRefresh: fn(),
  handleStatusChange: fn(),
  isPending: false,
  penalties: [penalty],
  reconcile: fn(async () => true),
  reconciliationRequired: {},
  removedIds: new Set<string>(),
  resetKey: Symbol('integrity-penalties-pagination'),
  revokeWithConfirmation: fn(async () => {}),
  scopeAvailable: true,
  selectedStatus: 'active',
} satisfies IntegrityPenaltiesState<IntegrityPenaltyRecord>

export const ReportTable: Story = {
  render: () => (
    <main className='min-h-screen bg-background p-6 text-foreground'>
      <IntegrityPenaltiesTable
        initialStatus='active'
        state={confirmedRevokeState}
      />
    </main>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('columnheader', { name: 'Multiplier' }),
    ).toBeNull()
  },
}

export const EmptyTable: Story = {
  render: () => (
    <main className='min-h-screen bg-background p-6 text-foreground'>
      <IntegrityPenaltiesTable
        initialStatus='active'
        state={{ ...confirmedRevokeState, penalties: [] }}
      />
    </main>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('No penalties found')).toBeVisible()
  },
}
