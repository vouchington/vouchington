import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { toast } from 'sonner'

import { OpenQueueLink } from '@/components/communities/open-queue-link'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'

const meta = {
  title: 'Design System/Components/Toaster',
  component: Toaster,
} satisfies Meta<typeof Toaster>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <main className='min-h-screen bg-background p-6 text-foreground'>
      <div className='flex flex-wrap gap-2'>
        <Button onClick={() => toast.success('Saved your changes')}>Success toast</Button>
        <Button
          variant='destructive'
          onClick={() => toast.error('Something went wrong')}
        >
          Error toast
        </Button>
        <Button
          variant='outline'
          onClick={() => toast('Heads up', { description: 'A neutral message' })}
        >
          Message toast
        </Button>
      </div>
      <Toaster />
    </main>
  ),
}

export const LinkAction: Story = {
  render: () => (
    <main className='min-h-screen bg-background p-6 text-foreground'>
      <Button
        onClick={() =>
          toast.success('Returned to the approval queue', {
            id: 'link-action',
            description: 'Approve it to publish it.',
            action: (
              <OpenQueueLink
                communitySlug='credit-cards'
                label='Open queue'
                onOpen={() => toast.dismiss('link-action')}
              />
            ),
          })
        }
      >
        Toast with a link
      </Button>
      <Toaster />
    </main>
  ),
}
