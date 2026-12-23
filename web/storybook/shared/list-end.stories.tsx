import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ListEnd } from '@/components/shared/list-end'

const meta = {
  title: 'Shared/ListEnd',
  component: ListEnd,
} satisfies Meta<typeof ListEnd>

export default meta
type Story = StoryObj<typeof meta>

/** Only screen readers get the text. It takes the focus when nothing else has it. */
export const Default: Story = {
  render: () => (
    <div>
      <p>Last row</p>
      <ListEnd />
    </div>
  ),
}
