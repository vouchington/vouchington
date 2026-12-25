import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import {
  LandingCardList,
  LandingCards,
  LandingCardsSkeleton,
} from '@/components/explore/landing-cards'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Explore/Landing Cards',
  component: LandingCards,
  decorators: [
    Story => (
      <StoryFrame width='max-w-4xl'>
        <Story />
      </StoryFrame>
    ),
  ],
} satisfies Meta<typeof LandingCards>

export default meta
type Story = StoryObj<typeof meta>

export const Sources: Story = {
  args: {
    heading: 'Popular podcasts',
    viewAll: { href: '/podcasts', label: 'Browse podcasts' },
    items: [
      'Fintech Daily',
      'Points on the Go',
      'A longer show name that wraps onto two lines',
    ].map((title, index) => ({ id: String(index), href: `/source/show-${index}/latest`, title })),
  },
}

export const Posts: Story = {
  args: {
    heading: 'Newest reviews',
    viewAll: { href: '/reviews?q=%23ai', label: 'See all matching reviews' },
    items: [
      {
        id: 'review',
        href: '/review/fixture-review',
        title: 'Une année avec un assistant',
        language: { declared_language: 'fr' },
        createdAt: '2026-05-01T12:00:00.000Z',
      },
    ],
  },
}

export const Loading: Story = {
  args: { heading: '', viewAll: { href: '/podcasts', label: '' }, items: [] },
  render: () => <LandingCardsSkeleton />,
}

export const ListOnly: Story = {
  args: Sources.args,
  render: ({ items }) => <LandingCardList items={items} />,
}
