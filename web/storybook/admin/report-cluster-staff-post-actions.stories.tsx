import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ReportClusterStaffPostActions } from '@/components/admin/report-cluster-staff-post-actions'
import type { AdminModerationReportCluster } from '@/components/admin/reports-client-types'
import { StoryFrame } from '@/storybook/story-frame'

const postCluster = {
  entity_type: 'post',
  entity_id: '0198f0a0-0000-7000-8000-000000000001',
  reports: [{ id: '0198f0a0-0000-7000-8000-000000000002' }],
} as AdminModerationReportCluster

const meta = {
  title: 'Admin/Report Cluster Staff Post Actions',
  component: ReportClusterStaffPostActions,
} satisfies Meta<typeof ReportClusterStaffPostActions>

export default meta
type Story = StoryObj<typeof meta>

export const ReportedPost: Story = {
  args: { disabled: false, cluster: postCluster },
  render: args => (
    <StoryFrame>
      <div className='flex flex-wrap gap-2'>
        <ReportClusterStaffPostActions {...args} />
      </div>
    </StoryFrame>
  ),
}
