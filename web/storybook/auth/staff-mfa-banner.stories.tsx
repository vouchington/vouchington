import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { StaffMfaBanner } from '@/components/auth/staff-mfa-banner'

const meta = {
  title: 'Auth/Staff MFA Banner',
  component: StaffMfaBanner,
} satisfies Meta<typeof StaffMfaBanner>

export default meta
type Story = StoryObj<typeof meta>

export const Required: Story = {
  args: { required: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Set up two-factor sign-in' }),
    ).toHaveAttribute('href', '/my/identity')
  },
}

export const NotRequiredRendersNothing: Story = {
  args: { required: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('link')).toBeNull()
  },
}
