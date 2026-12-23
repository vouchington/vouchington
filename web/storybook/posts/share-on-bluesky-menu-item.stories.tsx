import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ShareOnBlueskyMenuItem } from '@/components/posts/share-on-bluesky-menu-item'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Posts/Share On Bluesky Menu Item',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Open: Story = {
  render: () => (
    <StoryFrame width='max-w-sm'>
      <DropdownMenu
        defaultOpen
        modal={false}
      >
        <DropdownMenuTrigger>More actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <ShareOnBlueskyMenuItem
            title='Which travel card has the best lounge access?'
            pathname='/discussion/best-lounge-access'
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </StoryFrame>
  ),
}
