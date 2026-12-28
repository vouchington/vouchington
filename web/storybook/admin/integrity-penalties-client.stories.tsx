import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { IntegrityPenaltiesClient } from '@/components/admin/integrity-penalties-client'
import type { IntegrityPenaltyRecord } from '@/components/admin/use-integrity-penalties'
import { StoryFrame } from '@/storybook/story-frame'

const penalty: IntegrityPenaltyRecord = {
  id: 'storybook-penalty',
  user_id: 'storybook-user',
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
  reason: 'mass_report_campaign',
  source_flag_id: 'storybook-flag',
  created_by_id: 'storybook-admin',
  revoked_at: null,
  revoked_by_id: null,
  created_at: '2026-06-05T17:40:00.000Z',
}

const meta = {
  title: 'Admin/Integrity Penalties Client',
  component: IntegrityPenaltiesClient,
} satisfies Meta<typeof IntegrityPenaltiesClient>

export default meta
type Story = StoryObj<typeof meta>

export const ActivePenalty: Story = {
  args: {
    endpoint: '/api/v1/report-integrity/penalties',
    flagsPath: '/report-integrity/flags',
    initialData: {
      results: [penalty],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    },
    initialStatus: 'active',
    penaltiesPath: '/report-integrity/penalties',
    getById: async () => ({ penalty }),
    revoke: async () => ({ penalty }),
  },
  render: args => (
    <StoryFrame width='max-w-5xl'>
      <IntegrityPenaltiesClient {...args} />
    </StoryFrame>
  ),
}
