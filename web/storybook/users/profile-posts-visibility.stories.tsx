import { ProfileBlockProvider } from '@/components/users/profile-block-provider'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ProfilePostsVisibility } from '@/components/users/profile-posts-visibility'
import { ProfileBlockContext } from '@/components/users/profile-block-context'
import { publicUsers } from '@/storybook/entities/fixtures/users'

const meta = {
  title: 'Users/Profile Posts Visibility',
  component: ProfilePostsVisibility,
  args: { children: 'Profile posts' },
} satisfies Meta<typeof ProfilePostsVisibility>

export default meta
type Story = StoryObj<typeof meta>
const userId = publicUsers[0]!.id

export const Visible: Story = {
  render: args => (
    <ProfileBlockProvider userId={userId}>
      <ProfilePostsVisibility {...args} />
    </ProfileBlockProvider>
  ),
}

const blocked = { userId, blocked: true, setBlocked: () => {} }
export const Blocked: Story = {
  render: args => (
    <ProfileBlockContext.Provider value={blocked}>
      <ProfilePostsVisibility {...args} />
    </ProfileBlockContext.Provider>
  ),
}
