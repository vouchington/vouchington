import { useRef } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ListContinuation } from '@/components/shared/list-continuation'
import { Button } from '@/components/ui/button'

const meta = {
  title: 'Shared/ListContinuation',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

function Example() {
  const sentinelRef = useRef<HTMLDivElement>(null)
  return (
    <ListContinuation
      isShown
      sentinelRef={sentinelRef}
    >
      <Button variant='outline'>Load more</Button>
    </ListContinuation>
  )
}

export const WithButton: Story = { render: () => <Example /> }
