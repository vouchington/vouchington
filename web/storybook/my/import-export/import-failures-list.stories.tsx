import type { Meta, StoryObj } from '@storybook/nextjs-vite'

import { ImportFailuresList } from '@/components/my/import-export/import-failures-list'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'My/Import Failures List',
  component: ImportFailuresList,
  render: args => (
    <StoryFrame width='max-w-xl'>
      <ImportFailuresList {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof ImportFailuresList>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    failures: [
      { id: 'row-1', input: 'not a url', status: 'error', error_code: 'INVALID_URL' },
      {
        id: 'row-2',
        input: 'https://loyaltylobby.com',
        status: 'error',
        error_code: 'INVALID_FEED_CONTENT',
      },
    ],
    onPutBack: () => {},
  },
}
