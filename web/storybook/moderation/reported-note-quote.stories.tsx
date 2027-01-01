import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { ReportedNoteQuote } from '@/components/moderation/reported-note-quote'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Moderation/Reported Note Quote',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const LeftToRight: Story = {
  render: () => (
    <StoryFrame>
      <ReportedNoteQuote note='You would like this one. Read the second half first.' />
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('You would like this one. Read the second half first.'),
    ).toBeVisible()
  },
}

export const RightToLeft: Story = {
  render: () => (
    <StoryFrame>
      <ReportedNoteQuote note='שלום, כדאי לקרוא את זה.' />
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('שלום, כדאי לקרוא את זה.')).toBeVisible()
  },
}
