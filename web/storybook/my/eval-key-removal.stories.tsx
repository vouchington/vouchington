import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { EvalKeyRemoval, EvalKeySettings } from '@/components/my/eval-key-removal'
import '@/storybook/mocks/client-api-instance'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'My/Eval key removal',
  component: EvalKeyRemoval,
  render: args => (
    <StoryFrame>
      <EvalKeyRemoval {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof EvalKeyRemoval>
export default meta
export const SavedKey: StoryObj<typeof meta> = {
  args: { initialKeys: [{ id: 'saved', provider: 'gemini', last_four: '1234' }] },
}

const unavailable = Promise.resolve(null)
export const ReadFailure: StoryObj<typeof meta> = {
  args: { initialKeys: [] },
  render: () => (
    <StoryFrame>
      <EvalKeySettings keysPromise={unavailable} />
    </StoryFrame>
  ),
}
