import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ListContinuation } from '@/components/shared/list-continuation'
import { Button } from '@/components/ui/button'

const meta = {
  title: 'Shared/ListContinuation',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const WithButton: Story = {
  render: () => (
    <ListContinuation isShown>
      <Button variant='outline'>Load more</Button>
    </ListContinuation>
  ),
}
