import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { UserModNoteRow } from '@/components/moderation/user-mod-note-row'
import { communities } from '@/storybook/entities/fixtures/communities'
import { publicUsers } from '@/storybook/entities/fixtures/users'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Moderation/User Mod Note Row',
  component: UserModNoteRow,
} satisfies Meta<typeof UserModNoteRow>

export default meta
type Story = StoryObj<typeof meta>

export const Deleting: Story = {
  args: {
    note: {
      id: 'note-to-delete',
      created_at: '2026-05-01T00:00:00.000Z',
      target_user_id: publicUsers[0]!.id,
      author_user_id: publicUsers[1]!.id,
      author_username: publicUsers[1]!.username ?? null,
      author_display_name: publicUsers[1]!.verified_display_name ?? null,
      author_is_deleted: false,
      community_id: communities[0]!.id,
      community_name: communities[0]!.name,
      body: 'The cardholder provided a screenshot.',
      deleted_at: null,
    },
    deletingId: 'note-to-delete',
    onDelete: () => {},
  },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button')
    await expect(button).toBeDisabled()
    await expect(button).toHaveAttribute('aria-busy', 'true')
  },
  render: args => (
    <StoryFrame width='max-w-md'>
      <UserModNoteRow {...args} />
    </StoryFrame>
  ),
}
