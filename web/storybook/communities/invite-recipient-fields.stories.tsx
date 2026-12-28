import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { useState } from 'react'
import { InviteRecipientFields } from '@/components/communities/invite-recipient-fields'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Communities/Invite Recipient Fields',
  component: InviteRecipientFields,
  render: args => <InviteRecipientFieldsDemo {...args} />,
} satisfies Meta<typeof InviteRecipientFields>

export default meta
type Story = StoryObj<typeof meta>

function InviteRecipientFieldsDemo({
  email,
  username,
  disabled,
}: React.ComponentProps<typeof InviteRecipientFields>) {
  const [recipient, setRecipient] = useState({ email, username })
  return (
    <StoryFrame width='max-w-xl'>
      <InviteRecipientFields
        {...recipient}
        disabled={disabled}
        onChange={setRecipient}
      />
    </StoryFrame>
  )
}

export const Empty: Story = {
  args: { email: '', username: '', disabled: false, onChange: () => {} },
}

export const Sending: Story = {
  args: { email: '', username: 'alex', disabled: true, onChange: () => {} },
}
