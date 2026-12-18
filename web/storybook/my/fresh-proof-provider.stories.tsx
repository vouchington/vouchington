import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { FreshProofProvider } from '@/components/my/fresh-proof-provider'
import { StoryFrame } from '@/storybook/story-frame'

const meta = { title: 'My/Fresh Proof Provider' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const SharesOneProof: Story = {
  render: () => (
    <StoryFrame>
      <FreshProofProvider>
        <p>Sections beneath this provider share one unused confirmation.</p>
      </FreshProofProvider>
    </StoryFrame>
  ),
}
