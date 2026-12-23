import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { ExperienceSubjectFields } from '@/components/posts/experience-subject-fields'

const meta = {
  title: 'Posts/Experience Subject Fields',
  component: ExperienceSubjectFields,
  args: {
    currentUserId: 'author-1',
    currentUserName: 'Jordan',
    subjectOptions: [
      { individual_id: 'member-1', name: 'Casey', awaiting_financial_access: false },
    ],
    selectedSubjectId: 'member-1',
    canManageProfile: true,
    profileLoading: false,
    profileError: false,
    disabled: false,
    onSubjectChange: fn(),
    onRetryProfile: fn(),
  },
} satisfies Meta<typeof ExperienceSubjectFields>

export default meta
type Story = StoryObj<typeof meta>

export const MemberAllowed: Story = {}

export const MemberNotAllowed: Story = {
  args: {
    subjectOptions: [{ individual_id: 'member-1', name: 'Casey', awaiting_financial_access: true }],
  },
}

export const ProfileLoadFailed: Story = { args: { profileError: true } }
