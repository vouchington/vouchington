import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect } from 'storybook/test'
import { RelationRow } from '@/components/users/relation-row'
import { Card } from '@/components/ui/card'
import { StoryFrame } from '@/storybook/story-frame'

const meta = { title: 'Users/Relation Row' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** The row next to a removed one takes the focus, without being a Tab stop itself. */
export const Focused: Story = {
  render: () => (
    <StoryFrame>
      <RelationRow id='topic-1'>
        <Card className='p-4'>Travel rewards</Card>
      </RelationRow>
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector<HTMLElement>('[data-focus-row]')!
    row.focus()
    await expect(row).toHaveFocus()
    await expect(row.tabIndex).toBe(-1)
  },
}
