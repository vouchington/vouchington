import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PodcastMenu } from '@/components/topics/podcast-menu'

const meta = {
  title: 'Entities/Topics/Podcast menu',
  component: PodcastMenu,
  args: { address: 'https://example.org/show.xml' },
} satisfies Meta<typeof PodcastMenu>

export default meta
export const Show: StoryObj<typeof meta> = {}
